import { hasSymbols, normalizeText, tokenize } from './normalize';
import { type ParsedQuery, parseQuery } from './query';
import { buildSnippet, type Snippet } from './snippet';

export type SearchField = 'title' | 'body' | 'name' | 'url' | 'ocr';

const FIELD_WEIGHTS: Record<SearchField, number> = {
  title: 3,
  name: 2.2,
  url: 1.4,
  body: 1,
  ocr: 0.8,
};
const FIELDS = Object.keys(FIELD_WEIGHTS) as SearchField[];
const K1 = 1.2;
const B = 0.75;
const MAX_BODY = 200_000;

export interface SearchDocument {
  id: string;
  kind: string;
  language: string | null;
  title: string;
  body: string;
  name: string;
  url: string;
  ocr: string;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
}

export interface SearchHit {
  id: string;
  kind: string;
  title: string;
  language: string | null;
  updatedAt: number;
  score: number;
  field: SearchField;
  match: 'exact' | 'prefix' | 'literal' | 'recent';
  snippet: Snippet;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
  indexed: number;
}

interface StoredDocument extends SearchDocument {
  lengths: Record<SearchField, number>;
  normalizedAll: string;
}

type Posting = Map<string, Partial<Record<SearchField, number>>>;

export class SearchIndex {
  private readonly docs = new Map<string, StoredDocument>();
  private readonly postings = new Map<string, Posting>();
  private readonly docTerms = new Map<string, Set<string>>();
  private sortedTerms: string[] | null = null;
  private readonly totalLengths: Record<SearchField, number> = {
    title: 0,
    body: 0,
    name: 0,
    url: 0,
    ocr: 0,
  };

  get size(): number {
    return this.docs.size;
  }

  clear(): void {
    this.docs.clear();
    this.postings.clear();
    this.docTerms.clear();
    this.sortedTerms = null;
    for (const field of FIELDS) this.totalLengths[field] = 0;
  }

  upsert(input: SearchDocument): void {
    this.remove(input.id);
    const doc: StoredDocument = {
      ...input,
      body: input.body.slice(0, MAX_BODY),
      lengths: { title: 0, body: 0, name: 0, url: 0, ocr: 0 },
      normalizedAll: '',
    };
    const terms = new Set<string>();
    for (const field of FIELDS) {
      const tokens = tokenize(doc[field], {
        splitIdentifiers: field === 'body' || field === 'name',
      });
      doc.lengths[field] = tokens.length;
      this.totalLengths[field] += tokens.length;
      for (const token of tokens) {
        let posting = this.postings.get(token);
        if (!posting) {
          posting = new Map();
          this.postings.set(token, posting);
          this.sortedTerms = null;
        }
        const entry = posting.get(doc.id) ?? {};
        entry[field] = (entry[field] ?? 0) + 1;
        posting.set(doc.id, entry);
        terms.add(token);
      }
    }
    doc.normalizedAll = normalizeText([doc.title, doc.name, doc.url, doc.body, doc.ocr].join('\n'));
    this.docs.set(doc.id, doc);
    this.docTerms.set(doc.id, terms);
  }

  remove(id: string): void {
    const doc = this.docs.get(id);
    if (!doc) return;
    for (const field of FIELDS) this.totalLengths[field] -= doc.lengths[field];
    for (const term of this.docTerms.get(id) ?? []) {
      const posting = this.postings.get(term);
      posting?.delete(id);
      if (posting && posting.size === 0) {
        this.postings.delete(term);
        this.sortedTerms = null;
      }
    }
    this.docs.delete(id);
    this.docTerms.delete(id);
  }

  search(input: string | ParsedQuery, limit = 50): SearchResult {
    const query = typeof input === 'string' ? parseQuery(input) : input;
    const accept = (doc: StoredDocument) =>
      doc.deleted === query.trash &&
      (query.kinds.length === 0 || query.kinds.includes(doc.kind)) &&
      (query.languages.length === 0 ||
        (doc.language !== null && query.languages.includes(doc.language)));

    if (query.terms.length === 0 && query.phrases.length === 0 && query.literal.length === 0) {
      const recent = [...this.docs.values()]
        .filter(accept)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return {
        hits: recent.slice(0, limit).map((doc) => this.hit(doc, 0, 'title', 'recent', query)),
        total: recent.length,
        indexed: this.docs.size,
      };
    }

    const scores = new Map<
      string,
      { score: number; field: SearchField; match: SearchHit['match'] }
    >();
    if (query.terms.length > 0) this.scoreTerms(query, scores);
    else if (query.phrases.length > 0) {
      for (const doc of this.docs.values())
        scores.set(doc.id, { score: 1, field: 'body', match: 'exact' });
    }

    const literal = hasSymbols(query.literal) ? query.literal.toLowerCase() : '';
    if (literal) {
      for (const doc of this.docs.values()) {
        if (!accept(doc)) continue;
        const haystack = `${doc.title}\n${doc.name}\n${doc.body}`.toLowerCase();
        if (!haystack.includes(literal)) continue;
        const existing = scores.get(doc.id);
        scores.set(doc.id, {
          score: (existing?.score ?? 0) + 6,
          field: existing?.field ?? 'body',
          match: 'literal',
        });
      }
    }

    const normalizedFull = normalizeText(query.literal).trim();
    const now = Date.now();
    const ranked: {
      doc: StoredDocument;
      score: number;
      field: SearchField;
      match: SearchHit['match'];
    }[] = [];
    for (const [id, entry] of scores) {
      const doc = this.docs.get(id);
      if (!doc || !accept(doc)) continue;
      if (query.phrases.some((phrase) => !doc.normalizedAll.includes(phrase))) continue;
      let score = entry.score;
      if (query.phrases.length > 0) score *= 1.8;
      if (normalizedFull.length > 2 && doc.normalizedAll.includes(normalizedFull)) score *= 1.6;
      if (normalizedFull.length > 0 && normalizeText(doc.title) === normalizedFull) score *= 2;
      const ageDays = Math.max(0, now - doc.updatedAt) / 86_400_000;
      score *= 1 + 0.15 * Math.exp(-ageDays / 45);
      ranked.push({ doc, score, field: entry.field, match: entry.match });
    }
    ranked.sort((a, b) => b.score - a.score || b.doc.updatedAt - a.doc.updatedAt);
    return {
      hits: ranked
        .slice(0, limit)
        .map(({ doc, score, field, match }) => this.hit(doc, score, field, match, query)),
      total: ranked.length,
      indexed: this.docs.size,
    };
  }

  private scoreTerms(
    query: ParsedQuery,
    scores: Map<string, { score: number; field: SearchField; match: SearchHit['match'] }>,
  ): void {
    const n = Math.max(1, this.docs.size);
    let candidates: Map<
      string,
      { score: number; best: number; field: SearchField; prefix: boolean }
    > | null = null;
    query.terms.forEach((term, i) => {
      const allowPrefix =
        term.length >= 2 && (i === query.terms.length - 1 ? query.prefixLast : term.length >= 3);
      const expansions = allowPrefix ? this.expand(term) : this.postings.has(term) ? [term] : [];
      const termScores = new Map<
        string,
        { score: number; best: number; field: SearchField; prefix: boolean }
      >();
      for (const expanded of expansions) {
        const posting = this.postings.get(expanded)!;
        const idf = Math.log(1 + (n - posting.size + 0.5) / (posting.size + 0.5));
        const discount =
          expanded === term ? 1 : 0.62 * Math.min(1, term.length / expanded.length + 0.3);
        for (const [docId, fields] of posting) {
          const doc = this.docs.get(docId)!;
          let docScore = 0;
          let bestField: SearchField = 'body';
          let bestFieldScore = 0;
          for (const field of FIELDS) {
            const tf = fields[field];
            if (!tf) continue;
            const avg = this.totalLengths[field] / n || 1;
            const norm = (tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * doc.lengths[field]) / avg));
            const fieldScore = idf * norm * FIELD_WEIGHTS[field] * discount;
            docScore += fieldScore;
            if (fieldScore > bestFieldScore) {
              bestFieldScore = fieldScore;
              bestField = field;
            }
          }
          const existing = termScores.get(docId);
          if (!existing || docScore > existing.best) {
            termScores.set(docId, {
              score: docScore,
              best: docScore,
              field: bestField,
              prefix: expanded !== term,
            });
          }
        }
      }
      if (candidates === null) {
        candidates = termScores;
        return;
      }
      const next = new Map<
        string,
        { score: number; best: number; field: SearchField; prefix: boolean }
      >();
      for (const [docId, entry] of termScores) {
        const previous = candidates.get(docId);
        if (previous) {
          next.set(docId, {
            score: previous.score + entry.score,
            best: Math.max(previous.best, entry.best),
            field: entry.best > previous.best ? entry.field : previous.field,
            prefix: previous.prefix || entry.prefix,
          });
        }
      }
      candidates = next;
    });
    for (const [docId, entry] of candidates ?? new Map()) {
      scores.set(docId, {
        score: entry.score,
        field: entry.field,
        match: entry.prefix ? 'prefix' : 'exact',
      });
    }
  }

  private expand(prefix: string): string[] {
    this.sortedTerms ??= [...this.postings.keys()].sort();
    const terms = this.sortedTerms;
    let lo = 0;
    let hi = terms.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (terms[mid]! < prefix) lo = mid + 1;
      else hi = mid;
    }
    const out: string[] = [];
    for (let i = lo; i < terms.length && out.length < 200; i++) {
      if (!terms[i]!.startsWith(prefix)) break;
      out.push(terms[i]!);
    }
    return out;
  }

  private hit(
    doc: StoredDocument,
    score: number,
    field: SearchField,
    match: SearchHit['match'],
    query: ParsedQuery,
  ): SearchHit {
    const needles = [...query.terms];
    if (match === 'literal' && query.literal) needles.push(normalizeText(query.literal));
    const source = field === 'title' ? doc.body || doc.title : doc[field] || doc.body || doc.title;
    return {
      id: doc.id,
      kind: doc.kind,
      title: doc.title,
      language: doc.language,
      updatedAt: doc.updatedAt,
      score,
      field,
      match,
      snippet: buildSnippet(source, needles, query.phrases),
    };
  }
}

import { normalizeText, tokenize } from './normalize';

export interface ParsedQuery {
  raw: string;
  terms: string[];
  phrases: string[];
  literal: string;
  kinds: string[];
  languages: string[];
  trash: boolean;
  prefixLast: boolean;
}

const KIND_ALIASES: Record<string, string> = {
  text: 'text',
  texto: 'text',
  nota: 'text',
  note: 'text',
  code: 'code',
  codigo: 'code',
  image: 'image',
  imagem: 'image',
  img: 'image',
  file: 'file',
  arquivo: 'file',
  link: 'link',
  url: 'link',
  checklist: 'checklist',
  lista: 'checklist',
  todo: 'checklist',
  table: 'table',
  tabela: 'table',
  ink: 'ink',
  desenho: 'ink',
  drawing: 'ink',
};

export function parseQuery(input: string): ParsedQuery {
  const kinds: string[] = [];
  const languages: string[] = [];
  const phrases: string[] = [];
  let trash = false;
  let rest = input.replace(/"([^"]+)"/g, (_, phrase: string) => {
    const normalized = normalizeText(phrase).trim();
    if (normalized) phrases.push(normalized);
    return ' ';
  });
  rest = rest.replace(
    /(?:^|\s)(type|tipo|lang|linguagem|is|in|em):(\S+)/gi,
    (_, key: string, value: string) => {
      const k = normalizeText(key);
      const v = normalizeText(value);
      if (k === 'type' || k === 'tipo') {
        const kind = KIND_ALIASES[v];
        if (kind) kinds.push(kind);
      } else if (k === 'lang' || k === 'linguagem') {
        languages.push(v);
      } else if (v === 'trash' || v === 'lixeira') {
        trash = true;
      }
      return ' ';
    },
  );
  const literal = rest.trim();
  return {
    raw: input,
    terms: tokenize(rest),
    phrases,
    literal,
    kinds,
    languages,
    trash,
    prefixLast: !/\s$/.test(input),
  };
}

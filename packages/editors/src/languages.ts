import type { LanguageSupport, StreamLanguage } from '@codemirror/language';

interface LanguageInfo {
  id: string;
  label: string;
  load?: () => Promise<LanguageSupport | StreamLanguage<unknown>>;
}

export const LANGUAGES: readonly LanguageInfo[] = [
  { id: 'plaintext', label: 'Texto simples' },
  {
    id: 'javascript',
    label: 'JavaScript',
    load: () => import('@codemirror/lang-javascript').then((m) => m.javascript()),
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    load: () =>
      import('@codemirror/lang-javascript').then((m) => m.javascript({ typescript: true })),
  },
  {
    id: 'jsx',
    label: 'JSX',
    load: () => import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true })),
  },
  {
    id: 'tsx',
    label: 'TSX',
    load: () =>
      import('@codemirror/lang-javascript').then((m) =>
        m.javascript({ jsx: true, typescript: true }),
      ),
  },
  { id: 'json', label: 'JSON', load: () => import('@codemirror/lang-json').then((m) => m.json()) },
  {
    id: 'python',
    label: 'Python',
    load: () => import('@codemirror/lang-python').then((m) => m.python()),
  },
  { id: 'rust', label: 'Rust', load: () => import('@codemirror/lang-rust').then((m) => m.rust()) },
  { id: 'go', label: 'Go', load: () => import('@codemirror/lang-go').then((m) => m.go()) },
  { id: 'java', label: 'Java', load: () => import('@codemirror/lang-java').then((m) => m.java()) },
  { id: 'cpp', label: 'C / C++', load: () => import('@codemirror/lang-cpp').then((m) => m.cpp()) },
  { id: 'css', label: 'CSS', load: () => import('@codemirror/lang-css').then((m) => m.css()) },
  { id: 'html', label: 'HTML', load: () => import('@codemirror/lang-html').then((m) => m.html()) },
  { id: 'xml', label: 'XML', load: () => import('@codemirror/lang-xml').then((m) => m.xml()) },
  { id: 'yaml', label: 'YAML', load: () => import('@codemirror/lang-yaml').then((m) => m.yaml()) },
  {
    id: 'markdown',
    label: 'Markdown',
    load: () => import('@codemirror/lang-markdown').then((m) => m.markdown()),
  },
  { id: 'sql', label: 'SQL', load: () => import('@codemirror/lang-sql').then((m) => m.sql()) },
  { id: 'php', label: 'PHP', load: () => import('@codemirror/lang-php').then((m) => m.php()) },
  { id: 'shell', label: 'Shell' },
];

const cache = new Map<string, Promise<LanguageSupport | StreamLanguage<unknown> | null>>();

export function loadLanguage(
  id: string,
): Promise<LanguageSupport | StreamLanguage<unknown> | null> {
  let pending = cache.get(id);
  if (!pending) {
    const info = LANGUAGES.find((l) => l.id === id);
    pending = info?.load ? info.load().catch(() => null) : Promise.resolve(null);
    cache.set(id, pending);
  }
  return pending;
}

export function languageLabel(id: string): string {
  return LANGUAGES.find((l) => l.id === id)?.label ?? id;
}

const RULES: readonly [string, RegExp][] = [
  ['php', /<\?php/],
  ['html', /<!doctype html|<html[\s>]|<(div|span|body|head|section|p)[\s>]/i],
  [
    'xml',
    /^\s*(?:<\?xml\b|<!DOCTYPE\s+(?!html\b)|<[\w:-]+(?:\s[^<>]*?)?\/>\s*$)|^\s*<[\w:-]+[\s>][\s\S]*<\/[\w:-]+>\s*$/i,
  ],
  ['rust', /\bfn \w+\s*\(|\blet mut\b|\bimpl\b|println!\(|::new\(\)|\bpub fn\b/],
  ['go', /^package \w+|\bfunc (\(\w+ \*?\w+\) )?\w+\(|:= /m],
  [
    'python',
    /^\s*(def \w+\(|class \w+(\(.*\))?:|from [\w.]+ import|import \w+$|if __name__ ==)|^\s*print\(/m,
  ],
  ['java', /\bpublic (static )?(final )?(class|void|interface)\b|System\.out\.print/],
  ['cpp', /#include\s*[<"]|\bstd::|\bint main\s*\(/],
  [
    'sql',
    /^\s*(select\s[\s\S]+\sfrom|insert into|update \w+ set|delete from|create (table|index|view)|alter table|with \w+ as)\b/im,
  ],
  [
    'tsx',
    /(interface \w+|: (string|number|boolean)\b)[\s\S]*<\w+[\s\S]*\/>|<\w+[^>]*\/>[\s\S]*(interface \w+|: (string|number)\b)/,
  ],
  [
    'typescript',
    /\binterface \w+\s*\{|\btype \w+\s*=|:\s*(string|number|boolean|void|unknown)\b|\bas const\b|<\w+>\(/,
  ],
  ['jsx', /return\s*\(\s*<\w+|<\w+ className=/],
  [
    'javascript',
    /\b(const|let|var) \w+\s*=|=>|\bfunction\s*\w*\(|console\.log|\bimport .* from ['"]|module\.exports|require\(['"]/,
  ],
  ['css', /^[\s\S]*[.#]?[\w-]+(\s*[,>+~]\s*[.#]?[\w-]+)*\s*\{[^{}]*:[^{}]*;[^{}]*\}/],
  [
    'shell',
    /^#!\/(usr\/)?bin\/(env )?(ba|z)?sh|^\s*(sudo|apt(-get)?|brew|npm|pnpm|yarn|git|cd|echo|export|curl|chmod|mkdir)\s/m,
  ],
  ['yaml', /^(?:[ \t]*#.*\r?\n|\s*\r?\n)*(?:---[ \t]*\r?\n)?([\w-]+:(?:[ \t].*)?\r?\n){2,}/],
];

export function detectLanguage(source: string): string | null {
  const text = source.slice(0, 20_000);
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      JSON.parse(source);
      return 'json';
    } catch {
      /* not json */
    }
  }
  for (const [id, pattern] of RULES) if (pattern.test(text)) return id;
  return null;
}

export function looksLikeCode(source: string): boolean {
  const lines = source.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return false;
  if (/^\s*[[{]/.test(source)) {
    try {
      JSON.parse(source);
      return true;
    } catch {
      /* fallthrough */
    }
  }
  const signals = lines.filter((line) =>
    /[;{}()=<>]\s*$|^\s{2,}\S|^\t|^\s*(\/\/|#|--|\/\*)/.test(line),
  ).length;
  const symbolDensity = (source.match(/[{}()[\];=<>]/g)?.length ?? 0) / Math.max(1, source.length);
  return detectLanguage(source) !== null && (signals / lines.length > 0.3 || symbolDensity > 0.04);
}

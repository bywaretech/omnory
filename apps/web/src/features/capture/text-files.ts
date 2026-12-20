export const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024;

const EXT_TO_LANG: Record<string, string> = {
  // Config & Data
  yml: 'yaml',
  yaml: 'yaml',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  webmanifest: 'json',
  xml: 'xml',
  plist: 'xml',
  xhtml: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  csproj: 'xml',
  toml: 'plaintext',
  ini: 'plaintext',
  cfg: 'plaintext',
  conf: 'plaintext',
  env: 'shell',
  properties: 'plaintext',
  editorconfig: 'plaintext',
  gitignore: 'plaintext',
  dockerignore: 'plaintext',
  npmrc: 'plaintext',
  // Web
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  // Backend / Systems
  py: 'python',
  pyi: 'python',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'java',
  kts: 'java',
  gradle: 'java',
  c: 'cpp',
  h: 'cpp',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  cs: 'cpp',
  php: 'php',
  rb: 'plaintext',
  swift: 'plaintext',
  dart: 'plaintext',
  lua: 'plaintext',
  r: 'plaintext',
  // Shell & DevOps
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  fish: 'shell',
  dockerfile: 'shell',
  mk: 'shell',
  // Database & Query
  sql: 'sql',
  ddl: 'sql',
  dml: 'sql',
  graphql: 'plaintext',
  gql: 'plaintext',
  prisma: 'plaintext',
  // Docs, Logs & Delimited
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  txt: 'plaintext',
  log: 'plaintext',
  csv: 'plaintext',
  tsv: 'plaintext',
  diff: 'plaintext',
  patch: 'plaintext',
};

const BASENAME_TO_LANG: Record<string, string> = {
  dockerfile: 'shell',
  makefile: 'shell',
  procfile: 'shell',
  '.env': 'shell',
  '.env.local': 'shell',
  '.env.example': 'shell',
  '.env.development': 'shell',
  '.env.production': 'shell',
  '.gitignore': 'plaintext',
  '.dockerignore': 'plaintext',
  '.editorconfig': 'plaintext',
  '.npmrc': 'plaintext',
  '.prettierrc': 'json',
  '.eslintrc': 'json',
};

const TEXT_MIMES = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/xhtml+xml',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/sql',
  'application/x-sh',
  'application/x-httpd-php',
]);

export function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1);
}

/** Detect whether a file is a readable text/code/config format by name or MIME. */
export function isTextLikeFile(name: string, mime: string): boolean {
  const normalizedMime = mime.toLowerCase().split(';')[0]?.trim() ?? '';
  if (normalizedMime === 'image/svg+xml' || normalizedMime === 'application/pdf') return false;
  if (normalizedMime.startsWith('text/')) return true;
  if (TEXT_MIMES.has(normalizedMime)) return true;

  const base = name.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  if (base in BASENAME_TO_LANG) return true;
  if (base.startsWith('.env.')) return true;

  const ext = fileExtension(base);
  return ext !== '' && ext in EXT_TO_LANG;
}

/** Map a filename / MIME to one of Omnory's CodeMirror language IDs. */
export function languageForFilename(name: string, mime = ''): string {
  const base = name.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  if (base in BASENAME_TO_LANG) return BASENAME_TO_LANG[base]!;
  if (base.startsWith('.env.')) return 'shell';

  const ext = fileExtension(base);
  if (ext && ext in EXT_TO_LANG) return EXT_TO_LANG[ext]!;

  const normalizedMime = mime.toLowerCase().split(';')[0]?.trim() ?? '';
  if (normalizedMime.includes('yaml')) return 'yaml';
  if (normalizedMime.includes('json')) return 'json';
  if (normalizedMime.includes('xml')) return 'xml';
  if (normalizedMime.includes('html')) return 'html';
  if (normalizedMime.includes('css')) return 'css';
  if (normalizedMime.includes('javascript')) return 'javascript';
  if (normalizedMime.includes('typescript')) return 'typescript';
  if (normalizedMime.includes('markdown')) return 'markdown';
  if (normalizedMime.includes('sql')) return 'sql';
  if (normalizedMime.includes('sh')) return 'shell';
  return 'plaintext';
}

/** Reject binary buffers (NUL bytes or excessive control characters) before decoding as text. */
export function isLikelyTextBytes(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  const sampleLen = Math.min(bytes.length, 8192);
  let control = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i]!;
    if (b === 0) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20 && b !== 0x1b)) control++;
  }
  return control / sampleLen < 0.05;
}

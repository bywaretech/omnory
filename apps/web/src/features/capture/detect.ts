import {
  type BlockContent,
  docFromPlainText,
  looksLikeUrl,
  normalizeUrlInput,
} from '@omnory/domain';
import { detectDelimited, looksLikeMarkdown, markdownToRich } from '@omnory/transform';
import { detectLanguage, looksLikeCode } from '@omnory/editors';
import DOMPurify from 'dompurify';

const MAX_PASTE = 5_000_000;

export function contentFromText(raw: string): BlockContent {
  const text = raw.length > MAX_PASTE ? raw.slice(0, MAX_PASTE) : raw;
  const trimmed = text.trim();
  if (looksLikeUrl(trimmed)) {
    return { kind: 'link', url: normalizeUrlInput(trimmed) ?? trimmed, title: '', note: '' };
  }
  if (/^[[{]/.test(trimmed) && trimmed.length > 2 && isJson(trimmed)) {
    return { kind: 'code', language: 'json', source: text, lineNumbers: false, filename: null };
  }
  const language = detectLanguage(text);
  if (language === 'xml' || language === 'yaml' || looksLikeCode(text)) {
    return {
      kind: 'code',
      language: language ?? 'plaintext',
      source: text,
      lineNumbers: false,
      filename: null,
    };
  }
  const table = detectDelimited(text);
  if (table && table.rows.length >= 2 && (table.delimiter === '\t' || table.rows[0]!.length >= 2)) {
    return { kind: 'table', header: true, rows: table.rows };
  }
  if (looksLikeMarkdown(text)) return { kind: 'text', doc: markdownToRich(text) };
  return { kind: 'text', doc: docFromPlainText(trimmed.replace(/\n{3,}/g, '\n\n')) };
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'b',
      'strong',
      'i',
      'em',
      's',
      'strike',
      'del',
      'u',
      'code',
      'pre',
      'a',
      'ul',
      'ol',
      'li',
      'blockquote',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'div',
      'span',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'td',
      'th',
    ],
    ALLOWED_ATTR: ['href'],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i,
    RETURN_TRUSTED_TYPE: false,
  });
}

export function htmlIsMeaningful(html: string): boolean {
  return /<(h[1-6]|ul|ol|li|strong|b|em|i|a|blockquote|pre|code|table|th|td)[\s>]/i.test(html);
}

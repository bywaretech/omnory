import type { SearchDocument, SearchResult } from '@omnory/search';

export type SearchRequest =
  | { type: 'upsert'; docs: SearchDocument[] }
  | { type: 'remove'; ids: string[] }
  | { type: 'clear' }
  | { type: 'query'; id: number; text: string; limit: number };

export type SearchResponse =
  | { type: 'result'; id: number; result: SearchResult; took: number }
  | { type: 'ready'; indexed: number };

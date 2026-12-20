/// <reference lib="webworker" />
import { SearchIndex } from '@omnory/search';
import type { SearchRequest, SearchResponse } from './protocol';

const index = new SearchIndex();
const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: SearchResponse) => scope.postMessage(message);

scope.onmessage = (event: MessageEvent<SearchRequest>) => {
  const message = event.data;
  switch (message.type) {
    case 'upsert':
      for (const doc of message.docs) index.upsert(doc);
      post({ type: 'ready', indexed: index.size });
      break;
    case 'remove':
      for (const id of message.ids) index.remove(id);
      post({ type: 'ready', indexed: index.size });
      break;
    case 'clear':
      index.clear();
      post({ type: 'ready', indexed: 0 });
      break;
    case 'query': {
      const started = performance.now();
      const result = index.search(message.text, message.limit);
      post({ type: 'result', id: message.id, result, took: performance.now() - started });
      break;
    }
  }
};

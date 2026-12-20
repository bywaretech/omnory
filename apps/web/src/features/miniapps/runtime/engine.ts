import { tr } from '../../../app/tr';
import {
  contentSchema,
  miniAppDocumentSchema,
  type BlockContent,
  type BlockId,
  type MiniAppId,
  type MiniAppDocument,
} from '@omnory/domain';
import type { AppServices } from '../../../app/services';
export function createMiniApp(
  id: MiniAppId,
  title: string,
  data: Partial<MiniAppDocument> = {},
): BlockContent {
  const document = miniAppDocumentSchema.parse(data);
  return contentSchema.parse({
    kind: 'code',
    language: 'json',
    filename: `${title}.json`,
    source: JSON.stringify(document),
    lineNumbers: false,
    miniApp: { id, title, schemaVersion: 1 },
  });
}
export function miniAppSession(services: AppServices, id: BlockId) {
  const read = () => {
    if (services.isClosed) throw new Error(tr('tools.workspaceClosed'));
    const block = services.store.getState().blocks.get(id);
    if (
      !block ||
      block.deletedAt !== null ||
      block.content.kind !== 'code' ||
      !block.content.miniApp
    )
      throw new Error(tr('tools.appUnavailable'));
    return block;
  };
  return {
    read: () => {
      const block = read();
      if (block.content.kind !== 'code') throw new Error(tr('tools.invalidApp'));
      return {
        source: block.content.source,
        document: miniAppDocumentSchema.parse(JSON.parse(block.content.source)),
      };
    },
    commit: (expectedSource: string, data: MiniAppDocument) => {
      const block = read();
      if (block.content.kind === 'code' && block.content.miniApp?.schemaVersion !== 1)
        throw new Error(tr('tools.unsupportedAppVersion'));
      if (block.locked || block.content.kind !== 'code') throw new Error(tr('tools.appLocked'));
      if (block.content.source !== expectedSource)
        throw new Error(tr('tools.theContentChangedReopenTheAppToReviewThe'));
      services.commands.updateContent(
        id,
        contentSchema.parse({
          ...block.content,
          source: JSON.stringify(miniAppDocumentSchema.parse(data)),
        }),
      );
    },
  };
}

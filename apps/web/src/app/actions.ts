import { defaultSize, livePlacements, placementRect } from '@omnory/application';
import {
  assetIdsOf,
  type Block,
  type BlockContent,
  type BlockId,
  clipboardPayloadSchema,
  type ClipboardPayload,
  contentTitle,
  contentToPlainText,
  docFromPlainText,
  richToPlainText,
  emptyDoc,
  isContentEmpty,
  isDomainError,
  parseSafeUrl,
  uuidv7,
} from '@omnory/domain';
import { type Point, unionRects } from '@omnory/workspace';
import { cameraStore } from '../state/camera';
import { useUi } from '../state/ui';
import { contentFromText, htmlIsMeaningful, sanitizeHtml } from '../features/capture/detect';
import { isTextLikeFile } from '../features/capture/text-files';
import { isDocxFile } from '../features/docx/docx-mime';
import { isXlsxFile } from '../features/sheets/xlsx-parser';
import { isZipFile } from '../features/archive/zip';
import type { AppServices } from './services';
import { keyBuffer } from './keyBuffer';
import { tr } from './tr';
import { formatBytes, useI18nStore } from '../i18n';
import { MAX_FILE_BYTES } from '../features/assets/assets';

export const CLIPBOARD_MIME = 'application/x-omnory+json';

export type Actions = ReturnType<typeof createActions>;

export function createActions(services: AppServices) {
  const { store, commands, revisions } = services;
  const ui = () => useUi.getState();
  const state = () => store.getState();

  const viewportCenter = (): Point => {
    const r = cameraStore.visibleRect();
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  };

  const selectedIds = (): BlockId[] =>
    [...ui().selection].filter((id) => state().blocks.get(id)?.deletedAt === null);

  let lastCreatedAt = Number.NEGATIVE_INFINITY;

  const kindLabel = (kind: string) => tr(`kinds.${kind}` as 'kinds.text');

  const actions = {
    viewportCenter,
    selectedIds,

    create(
      content: BlockContent,
      at?: Point,
      options: { edit?: boolean; centered?: boolean } = {},
    ): BlockId {
      const anchor = at ?? viewportCenter();
      const id = commands.create(
        { content },
        { anchor, centered: options.centered ?? !at, avoidCollisions: !at || options.centered },
      );
      ui().select([id]);
      ui().announce(tr('a11y.created', { kind: kindLabel(content.kind) }));
      if (options.edit) actions.startEditing(id);
      return id;
    },

    createdRecently(): boolean {
      return performance.now() - lastCreatedAt < 600;
    },

    createText(at?: Point) {
      lastCreatedAt = performance.now();
      return actions.create({ kind: 'text', doc: emptyDoc() }, at, { edit: true, centered: !at });
    },

    insert(kind: 'text' | 'code' | 'checklist' | 'table' | 'link', at?: Point) {
      const content: BlockContent =
        kind === 'text'
          ? { kind: 'text', doc: emptyDoc() }
          : kind === 'code'
            ? {
                kind: 'code',
                language: 'plaintext',
                source: '',
                lineNumbers: false,
                filename: null,
              }
            : kind === 'checklist'
              ? { kind: 'checklist', title: '', items: [{ id: uuidv7(), text: '', done: false }] }
              : kind === 'table'
                ? {
                    kind: 'table',
                    header: true,
                    rows: [
                      ['', '', ''],
                      ['', '', ''],
                      ['', '', ''],
                    ],
                  }
                : { kind: 'link', url: '', title: '', note: '' };
      if (useUi.getState().view !== 'canvas') useUi.getState().setView('canvas');
      return actions.create(content, at, { edit: true, centered: true });
    },

    startEditing(id: BlockId) {
      const block = state().blocks.get(id);
      if (!block || block.deletedAt !== null) return;
      if (block.content.kind === 'text' && block.content.presentation === 'writer') {
        ui().select([id]);
        ui().openDialog({ type: 'focus', id });
        return;
      }
      if (block.content.kind === 'code' && block.content.miniApp) {
        ui().select([id]);
        ui().openDialog({ type: 'focus', id });
        return;
      }
      if (
        block.content.kind === 'file' &&
        (block.content.mime === 'application/pdf' ||
          isDocxFile(block.content.mime, block.content.name) ||
          isXlsxFile(block.content.mime, block.content.name) ||
          isZipFile(block.content.mime, block.content.name) ||
          isTextLikeFile(block.content.name, block.content.mime))
      ) {
        ui().select([id]);
        ui().openDialog({ type: 'focus', id });
        return;
      }
      if (block.content.kind === 'ink') {
        ui().select([id]);
        ui().openDialog({ type: 'focus', id });
        return;
      }
      if (block.locked) {
        ui().toast({ message: tr('toast.locked'), tone: 'warning' });
        return;
      }
      if (
        block.content.kind === 'image' ||
        block.content.kind === 'file' ||
        block.content.kind === 'unknown'
      ) {
        ui().select([id]);
        ui().setInspector(true);
        return;
      }
      const current = ui().editingId;
      if (current && current !== id) actions.stopEditing();
      revisions.begin(block);
      keyBuffer.clear();
      ui().startEditing(id);
      if (block.content.kind === 'text')
        keyBuffer.capture((pending) => {
          if (pending) actions.appendPlainText(id, pending);
          actions.stopEditing();
        });
      ui().announce(tr('a11y.editing', { kind: kindLabel(block.content.kind) }));
    },

    stopEditing() {
      const id = ui().editingId;
      if (!id) return;
      keyBuffer.clear();
      ui().stopEditing();
      store.sealCoalescing();
      const block = state().blocks.get(id);
      if (block && isContentEmpty(block.content) && block.content.kind !== 'link') {
        commands.purge([id]);
        ui().clearSelection();
        return;
      }
      void revisions.end(block);
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(`[data-block-id="${id}"]`)
          ?.focus({ preventScroll: true }),
      );
    },

    updateContent(id: BlockId, content: BlockContent, coalesceKey?: string) {
      commands.updateContent(id, content, coalesceKey);
    },

    trash(ids: BlockId[] = selectedIds()) {
      if (ids.length === 0) return;
      if (ui().editingId && ids.includes(ui().editingId!)) ui().stopEditing();
      const count = commands.trash(ids);
      ui().clearSelection();
      if (count > 0) {
        ui().toast({
          message: tr('toast.trashed', { count }),
          action: { label: tr('common.undo'), run: () => store.undo() },
        });
      }
    },

    restore(ids: BlockId[]) {
      commands.restore(ids);
      ui().toast({ message: tr('toast.restored', { count: ids.length }), tone: 'success' });
    },

    async purge(ids: BlockId[]) {
      const count = await services.purge(ids);
      ui().toast({ message: tr('toast.purged', { count }) });
    },

    duplicate(ids: BlockId[] = selectedIds()) {
      if (ids.length === 0) return;
      const created = commands.duplicate(ids);
      ui().select(created);
      ui().toast({ message: tr('toast.duplicated', { count: created.length }) });
    },

    selectAll() {
      ui().select(livePlacements(state()).map((p) => p.id));
    },

    expandGroups(ids: readonly BlockId[]): BlockId[] {
      return [...new Set(ids.flatMap((id) => commands.groupMembers(id)))];
    },

    group() {
      const ids = selectedIds();
      const grouped =
        ids.length > 1 &&
        ids.every(
          (id) =>
            state().placements.get(id)?.group &&
            state().placements.get(id)?.group === state().placements.get(ids[0]!)?.group,
        );
      if (grouped) {
        commands.ungroup(ids);
        ui().toast({ message: tr('toast.ungrouped') });
      } else if (ids.length > 1) {
        commands.group(ids);
        ui().toast({ message: tr('toast.grouped') });
      }
    },

    undo() {
      if (ui().editingId) actions.stopEditing();
      const tx = store.undo();
      if (!tx) ui().announce(tr('toast.nothingToUndo'));
      else ui().announce(tr('toast.undone', { label: tx.label }));
    },

    redo() {
      const tx = store.redo();
      if (tx) ui().announce(tr('toast.redone', { label: tx.label }));
    },

    async checkpoint() {
      if (ui().editingId) {
        const block = state().blocks.get(ui().editingId!);
        store.sealCoalescing();
        if (block) {
          await revisions.end(block);
          revisions.begin(block);
        }
      }
      await services.persistence.flush();
      if (services.persistence.getStatus().phase !== 'error')
        ui().toast({ message: tr('toast.checkpoint'), tone: 'success', duration: 2200 });
    },

    reveal(id: BlockId, options: { edit?: boolean } = {}) {
      const placement = state().placements.get(id);
      const block = state().blocks.get(id);
      if (!placement || !block) return;
      const previousView = ui().view;
      if (previousView !== 'canvas') ui().setView('canvas');
      ui().setRevealReturn({
        view: previousView,
        camera: cameraStore.camera,
        selection: [...ui().selection],
      });
      cameraStore.fit(placementRect(placement), { maxZoom: Math.max(1, cameraStore.camera.zoom) });
      ui().select([id]);
      ui().flash(id);
      ui().announce(
        tr('a11y.revealed', {
          title: contentTitle(block.content) || kindLabel(block.content.kind),
        }),
      );
      if (options.edit) actions.startEditing(id);
      else
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLElement>(`[data-block-id="${id}"]`)
            ?.focus({ preventScroll: true }),
        );
    },

    returnFromReveal(): boolean {
      const back = ui().revealReturn;
      if (!back) return false;
      ui().setRevealReturn(null);
      ui().setView(back.view);
      cameraStore.travel(back.camera, { record: false });
      ui().select(back.selection);
      return true;
    },

    fitAll() {
      const bounds = services.spatial.index.bounds();
      if (bounds) cameraStore.fit(bounds, { maxZoom: 1 });
      else
        cameraStore.travel({
          x: -cameraStore.viewport.w / 2,
          y: -cameraStore.viewport.h / 2,
          zoom: 1,
        });
    },

    fitSelection() {
      const rects = livePlacements(state(), selectedIds()).map(placementRect);
      const bounds = unionRects(rects);
      if (bounds) cameraStore.fit(bounds, { maxZoom: 2 });
    },

    zoomBy(factor: number) {
      const { viewport } = cameraStore;
      const camera = cameraStore.destination;
      const zoom = Math.min(8, Math.max(0.05, camera.zoom * factor));
      const center = { x: viewport.w / 2, y: viewport.h / 2 };
      const world = { x: center.x / camera.zoom + camera.x, y: center.y / camera.zoom + camera.y };
      cameraStore.travel(
        { zoom, x: world.x - center.x / zoom, y: world.y - center.y / zoom },
        { record: false },
      );
      ui().announce(tr('a11y.zoom', { percent: Math.round(zoom * 100) }));
    },

    zoomTo(zoom: number) {
      actions.zoomBy(zoom / cameraStore.destination.zoom);
    },

    async openLink(url: string) {
      const safe = parseSafeUrl(url);
      if (!safe) {
        ui().toast({ message: tr('toast.linkBlocked'), tone: 'warning' });
        return;
      }
      await services.platform.openExternal(safe.toString());
    },

    async importFiles(
      files: readonly File[],
      at?: Point,
      place?: (contents: BlockContent[], at?: Point) => unknown,
    ) {
      if (files.length === 0) return;
      const controller = new AbortController();
      let toastId: number | null = null;
      const labelFor = (index: number) =>
        files.length === 1
          ? tr('toast.importingFile', { name: files[0]!.name })
          : tr('toast.importing', { count: files.length - index });
      const showToast = (index: number, progress: number | null) => {
        if (toastId === null) {
          toastId = ui().toast({
            message: labelFor(index),
            progress,
            duration: Infinity,
            onCancel: () => controller.abort(),
          });
        } else {
          ui().updateToast(toastId, { message: labelFor(index), progress });
        }
      };
      const immediate = files.length > 1 || files.some((f) => f.size >= 300_000);
      let pendingTimer: ReturnType<typeof setTimeout> | null = null;
      if (immediate) {
        showToast(0, files.length > 1 ? 0.05 : null);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      } else {
        pendingTimer = setTimeout(() => {
          pendingTimer = null;
          if (!controller.signal.aborted) showToast(0, null);
        }, 120);
      }
      const contents: BlockContent[] = [];
      try {
        for (const [i, file] of files.entries()) {
          if (controller.signal.aborted) break;
          if (toastId !== null && i > 0) showToast(i, i / files.length);
          try {
            if (file.size > MAX_FILE_BYTES) {
              ui().toast({
                message: tr('errors.fileTooLarge', {
                  name: file.name,
                  limit: formatBytes(useI18nStore.getState().locale, MAX_FILE_BYTES),
                }),
                tone: 'danger',
              });
              continue;
            }
            contents.push(await services.assets.importFile(file, controller.signal));
          } catch (error) {
            if ((error as DOMException).name === 'AbortError') break;
            const message = isDomainError(error, 'storage.quota')
              ? tr('errors.quota')
              : tr('errors.importFailed', { name: file.name });
            ui().toast({ message, tone: 'danger', duration: 8000 });
          }
          if (toastId !== null) ui().updateToast(toastId, { progress: (i + 1) / files.length });
        }
      } finally {
        if (pendingTimer !== null) clearTimeout(pendingTimer);
        if (toastId !== null) ui().dismissToast(toastId);
      }
      if (contents.length === 0 || services.isClosed) return;
      if (place) place(contents, at);
      else actions.placeMany(contents, at);
    },

    placeMany(contents: BlockContent[], at?: Point) {
      if (ui().view !== 'canvas') ui().setView('canvas');
      const anchor = at ?? viewportCenter();
      const ids = commands.createMany(
        contents.map((content) => ({ content })),
        { anchor, centered: true, avoidCollisions: true },
        'import',
      );
      ui().select(ids);
      if (contents.length > 1)
        ui().toast({ message: tr('toast.imported', { count: ids.length }), tone: 'success' });
      const rects = livePlacements(state(), ids).map(placementRect);
      const bounds = unionRects(rects);
      const view = cameraStore.visibleRect();
      if (
        bounds &&
        (bounds.x < view.x ||
          bounds.y < view.y ||
          bounds.x + bounds.w > view.x + view.w ||
          bounds.y + bounds.h > view.y + view.h)
      ) {
        cameraStore.fit(bounds, { maxZoom: cameraStore.camera.zoom });
      }
      return ids;
    },

    async pasteData(data: DataTransfer, at?: Point) {
      const files = [...data.files];
      if (files.length > 0) {
        await actions.importFiles(files, at);
        return true;
      }
      const internal = data.getData(CLIPBOARD_MIME);
      if (internal && (await actions.pasteInternal(internal, at))) return true;
      const html = data.getData('text/html');
      const text = data.getData('text/plain');
      const uri = data.getData('text/uri-list');
      const firstUri =
        uri
          .split('\n')
          .find((l) => l && !l.startsWith('#'))
          ?.trim() ?? '';
      const plainUrl = /^\s*https?:\/\/\S+\s*$/.test(text);
      const onlyUri = !text.trim() && /^https?:\/\/\S+$/.test(firstUri);
      if (html && htmlIsMeaningful(html) && !plainUrl && !onlyUri) {
        const { loadHtmlToDoc } = await import('@omnory/editors');
        const toDoc = await loadHtmlToDoc();
        actions.placeMany([{ kind: 'text', doc: toDoc(sanitizeHtml(html)) as never }], at);
        return true;
      }
      const source = text || firstUri;
      if (!source.trim()) return false;
      actions.placeMany([contentFromText(source)], at);
      return true;
    },

    async pasteInternal(raw: string, at?: Point): Promise<boolean> {
      let payload: ClipboardPayload;
      try {
        payload = clipboardPayloadSchema.parse(JSON.parse(raw));
      } catch {
        return false;
      }
      try {
        const assetIds = [...new Set(payload.items.flatMap((item) => assetIdsOf(item.content)))];
        const assets = await Promise.all(assetIds.map((id) => services.repository.getAsset(id)));
        if (services.isClosed) return true;
        if (assets.some((asset) => !asset)) {
          ui().toast({ message: tr('toast.clipboardAssetsMissing'), tone: 'warning' });
          return true;
        }
        const copiedIds = new Set(payload.items.flatMap((item) => item.sourceId ?? []));
        const items = payload.items.map((item) => ({
          ...item,
          references: item.references?.filter((id) => copiedIds.has(id) || state().blocks.has(id)),
        }));
        const ids = commands.paste(items, at ?? viewportCenter());
        ui().select(ids);
        return true;
      } catch {
        if (!services.isClosed)
          ui().toast({ message: tr('toast.clipboardAssetsMissing'), tone: 'warning' });
        return true;
      }
    },

    copyPayload(ids: BlockId[] = selectedIds()): { text: string; json: string } | null {
      const blocks = ids.map((id) => state().blocks.get(id)).filter((b): b is Block => Boolean(b));
      const placements = livePlacements(state(), ids);
      if (blocks.length === 0) return null;
      const bounds = unionRects(placements.map(placementRect))!;
      const payload: ClipboardPayload = {
        v: 1,
        items: blocks.map((block) => {
          const p = state().placements.get(block.id)!;
          return {
            sourceId: block.id,
            references: block.references,
            content: block.content,
            dx: p.x - bounds.x - bounds.w / 2,
            dy: p.y - bounds.y - bounds.h / 2,
            w: p.w,
            h: p.h,
          };
        }),
      };
      return {
        text: blocks
          .map((b) => contentToPlainText(b.content))
          .filter(Boolean)
          .join('\n\n'),
        json: JSON.stringify(payload),
      };
    },

    appendPlainText(id: BlockId, text: string) {
      const block = state().blocks.get(id);
      if (!block || block.content.kind !== 'text' || block.locked) return;
      const added = docFromPlainText(text);
      const current = block.content.doc;
      const doc = richToPlainText(current).trim()
        ? { ...current, content: [...(current.content ?? []), ...(added.content ?? [])] }
        : added;
      actions.updateContent(id, { ...block.content, doc });
    },

    newTextFromPlain(text: string, at?: Point) {
      return actions.create({ kind: 'text', doc: docFromPlainText(text) }, at, { centered: true });
    },

    createFrame(at?: Point, title = '') {
      if (ui().view !== 'canvas') ui().setView('canvas');
      const w = 720;
      const h = 480;
      const center = at ?? viewportCenter();
      const id = commands.createFrame({ x: center.x - w / 2, y: center.y - h / 2, w, h }, title);
      ui().select([id]);
      actions.startEditing(id);
      return id;
    },

    frameSelection(ids: BlockId[] = selectedIds()) {
      const rects = livePlacements(state(), ids)
        .filter((p) => state().blocks.get(p.id)?.content.kind !== 'frame')
        .map(placementRect);
      const bounds = unionRects(rects);
      if (!bounds) return null;
      const pad = 40;
      const id = commands.createFrame(
        { x: bounds.x - pad, y: bounds.y - pad, w: bounds.w + pad * 2, h: bounds.h + pad * 2 },
        '',
      );
      ui().select([id]);
      actions.startEditing(id);
      ui().announce(tr('daily.frame.created'));
      return id;
    },

    inboxFrame(): BlockId {
      const labels = new Set(
        [tr('daily.capture.inbox'), 'Caixa de entrada', 'Inbox'].map((l) => l.toLowerCase()),
      );
      for (const block of state().blocks.values()) {
        if (
          block.deletedAt === null &&
          block.content.kind === 'frame' &&
          labels.has(block.content.title.trim().toLowerCase()) &&
          state().placements.has(block.id)
        )
          return block.id;
      }
      const all = unionRects(
        livePlacements(state(), [...state().placements.keys()]).map(placementRect),
      );
      const origin = all ? { x: all.x + all.w + 160, y: all.y } : { x: 0, y: 0 };
      return commands.createFrame({ ...origin, w: 400, h: 360 }, tr('daily.capture.inbox'));
    },

    captureToInbox(contents: BlockContent[]) {
      if (contents.length === 0) return [];
      const frameId = actions.inboxFrame();
      const frame = state().placements.get(frameId)!;
      const inside = commands
        .frameContents(frameId)
        .map((id) => state().placements.get(id)!)
        .filter(Boolean);
      const pad = 24;
      let y = Math.max(frame.y + pad, ...inside.map((p) => p.y + p.h + 16));
      const width = Math.max(200, frame.w - pad * 2);
      const ids: BlockId[] = [];
      for (const content of contents) {
        const size = defaultSize(content);
        const w = content.kind === 'image' ? Math.min(width, size.w) : width;
        const h = content.kind === 'image' ? Math.round(size.h * (w / size.w)) : size.h;
        const id = commands.create(
          { content, w, h },
          { anchor: { x: frame.x + pad, y } },
          'capture',
        );
        ids.push(id);
        y += h + 16;
      }
      const needed = y - frame.y + pad;
      const current = state().placements.get(frameId)!;
      if (needed > current.h) commands.resize(frameId, { h: Math.round(needed) });
      ui().toast({
        message: tr('daily.capture.saved'),
        tone: 'success',
        duration: 3500,
        action: {
          label: tr('timeline.reveal'),
          run: () => {
            ui().setView('canvas');
            actions.reveal(ids[0]!);
          },
        },
      });
      return ids;
    },

    blockKind(id: BlockId) {
      const block = state().blocks.get(id);
      return block && block.deletedAt === null ? block.content.kind : null;
    },

    togglePin(ids: BlockId[] = selectedIds()) {
      if (ids.length === 0) return;
      const pin = !ids.every((id) => state().blocks.get(id)?.pinned);
      commands.setPinned(ids, pin);
      ui().announce(tr(pin ? 'daily.pin.pin' : 'daily.pin.unpin'));
    },

    saveBookmark() {
      const bookmarks = services.settings.bookmarks;
      const bookmark = {
        id: uuidv7(),
        name: tr('zoom.bookmarkName', { n: bookmarks.length + 1 }),
        camera: cameraStore.camera,
      };
      void services.updateSettings({ bookmarks: [...bookmarks, bookmark].slice(-9) });
      ui().toast({ message: tr('toast.bookmarkSaved'), tone: 'success', duration: 2000 });
    },
  };
  return actions;
}

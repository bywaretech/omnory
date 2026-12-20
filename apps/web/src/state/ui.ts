import type { ColorTag } from '@omnory/domain';
import type { BlockId, Camera, ConnectorId } from './types';
import type { Guide } from '@omnory/workspace';
import { create } from 'zustand';

export type Tool = 'select' | 'hand' | 'pen' | 'connect';
export type View = 'canvas' | 'list' | 'gallery' | 'timeline' | 'graph';
export type SettingsTab = 'general' | 'privacy' | 'data' | 'account' | 'sync' | 'about';

type DialogState =
  | { type: 'sharing' }
  | { type: 'acceptShare'; id: string }
  | { type: 'miniapps' }
  | { type: 'organizer' }
  | { type: 'search' }
  | { type: 'palette' }
  | { type: 'export'; ids: BlockId[]; selectionText?: string }
  | { type: 'settings'; tab: SettingsTab }
  | { type: 'shortcuts' }
  | { type: 'transform'; ids: BlockId[] }
  | { type: 'focus'; id: BlockId; page?: number; query?: string; initialTool?: string }
  | { type: 'crop'; id: BlockId }
  | { type: 'reference'; id: BlockId; returnFocus?: boolean }
  | { type: 'backup' }
  | { type: 'restore' }
  | { type: 'protect'; mode: 'enable' | 'disable' | 'change' }
  | { type: 'confirmEmptyTrash' }
  | { type: 'due'; ids: BlockId[] }
  | { type: 'capture'; text?: string }
  | { type: 'templates' }
  | { type: 'document'; src: string; title: string }
  | { type: 'plans'; focus?: 'cloud'; intro?: 'welcome' }
  | { type: 'link'; resolve: (value: string | null) => void; initial: string };

export interface ToastSpec {
  id: number;
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'danger';
  action?: { label: string; run: () => void };
  progress?: number | null;
  onCancel?: () => void;
  duration?: number;
}

interface ContextMenuState {
  x: number;
  y: number;
  world: { x: number; y: number };
  target:
    | { type: 'canvas' }
    | { type: 'blocks'; ids: BlockId[] }
    | { type: 'connector'; id: ConnectorId };
}

interface RevealReturn {
  view: View;
  camera: Camera;
  selection: BlockId[];
}

interface UiState {
  tool: Tool;
  view: View;
  selection: ReadonlySet<BlockId>;
  selectedConnector: ConnectorId | null;
  editingId: BlockId | null;
  editSelectionText: string;
  inspectorOpen: boolean;
  focusMode: boolean;
  dialog: DialogState | null;
  contextMenu: ContextMenuState | null;
  guides: Guide[];
  marquee: { x: number; y: number; w: number; h: number } | null;
  revealReturn: RevealReturn | null;
  flashId: BlockId | null;
  toasts: ToastSpec[];
  announcement: string;
  listFilter: { kind: string | null; trash: boolean; collection: string | null };
  facets: Facets;

  setTool: (tool: Tool) => void;
  setView: (view: View) => void;
  select: (ids: Iterable<BlockId>) => void;
  toggleSelection: (ids: readonly BlockId[]) => void;
  clearSelection: () => void;
  selectConnector: (id: ConnectorId | null) => void;
  startEditing: (id: BlockId) => void;
  stopEditing: () => void;
  setEditSelectionText: (text: string) => void;
  setInspector: (open: boolean) => void;
  setFocusMode: (on: boolean) => void;
  openDialog: (dialog: DialogState) => void;
  closeDialog: () => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  setGuides: (guides: Guide[]) => void;
  setMarquee: (marquee: UiState['marquee']) => void;
  setRevealReturn: (value: RevealReturn | null) => void;
  flash: (id: BlockId) => void;
  toast: (toast: Omit<ToastSpec, 'id'>) => number;
  updateToast: (id: number, patch: Partial<ToastSpec>) => void;
  dismissToast: (id: number) => void;
  announce: (message: string) => void;
  setListFilter: (filter: Partial<UiState['listFilter']>) => void;
  setFacets: (facets: Partial<Facets>) => void;
  toggleTag: (tag: string) => void;
}

export interface Facets {
  tags: readonly string[];
  color: ColorTag | null;
  pinnedOnly: boolean;
}

export const EMPTY_FACETS: Facets = { tags: [], color: null, pinnedOnly: false };

export const facetsActive = (f: Facets) => f.tags.length > 0 || f.color !== null || f.pinnedOnly;

let toastId = 0;
let flashTimer: ReturnType<typeof setTimeout> | undefined;

export const useUi = create<UiState>((set, get) => ({
  tool: 'select',
  view: 'canvas',
  selection: new Set(),
  selectedConnector: null,
  editingId: null,
  editSelectionText: '',
  inspectorOpen: false,
  focusMode: false,
  dialog: null,
  contextMenu: null,
  guides: [],
  marquee: null,
  revealReturn: null,
  flashId: null,
  toasts: [],
  announcement: '',
  listFilter: { kind: null, trash: false, collection: null },
  facets: EMPTY_FACETS,

  setTool: (tool) => set({ tool, editingId: tool === 'select' ? get().editingId : null }),
  setView: (view) => set({ view, editingId: null }),
  select: (ids) => {
    const next = new Set(ids);
    const current = get().selection;
    if (next.size === current.size && [...next].every((id) => current.has(id))) return;
    set({ selection: next, selectedConnector: null });
  },
  toggleSelection: (ids) => {
    const next = new Set(get().selection);
    const allSelected = ids.every((id) => next.has(id));
    for (const id of ids) {
      if (allSelected) next.delete(id);
      else next.add(id);
    }
    set({ selection: next, selectedConnector: null });
  },
  clearSelection: () => {
    if (get().selection.size === 0 && get().selectedConnector === null) return;
    set({ selection: new Set(), selectedConnector: null });
  },
  selectConnector: (id) =>
    set({ selectedConnector: id, selection: id ? new Set() : get().selection }),
  startEditing: (id) =>
    set({
      editingId: id,
      selection: new Set([id]),
      selectedConnector: null,
      editSelectionText: '',
    }),
  stopEditing: () => set({ editingId: null, editSelectionText: '' }),
  setEditSelectionText: (text) => set({ editSelectionText: text }),
  setInspector: (open) => set({ inspectorOpen: open }),
  setFocusMode: (on) => set({ focusMode: on }),
  openDialog: (dialog) => set({ dialog, contextMenu: null }),
  closeDialog: () => set({ dialog: null }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setGuides: (guides) => {
    if (guides.length === 0 && get().guides.length === 0) return;
    set({ guides });
  },
  setMarquee: (marquee) => set({ marquee }),
  setRevealReturn: (revealReturn) => set({ revealReturn }),
  flash: (id) => {
    clearTimeout(flashTimer);
    set({ flashId: id });
    flashTimer = setTimeout(() => set({ flashId: null }), 1400);
  },
  toast: (toast) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts.slice(-3), { ...toast, id }] });
    return id;
  },
  updateToast: (id, patch) =>
    set({ toasts: get().toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }),
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  announce: (message) => {
    set({ announcement: '' });
    queueMicrotask(() => set({ announcement: message }));
  },
  setListFilter: (filter) => set({ listFilter: { ...get().listFilter, ...filter } }),
  setFacets: (facets) => set({ facets: { ...get().facets, ...facets } }),
  toggleTag: (tag) => {
    const tags = get().facets.tags;
    const next = tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag].slice(-4);
    set({ facets: { ...get().facets, tags: next } });
  },
}));

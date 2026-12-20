import { placementChange, placementRect } from '@omnory/application';
import type { BlockId } from '@omnory/domain';
import { unionRects } from '@omnory/workspace';
import type { AppServices } from '../../app/services';
import { tr } from '../../app/tr';
import { cameraStore } from '../../state/camera';
import { useUi } from '../../state/ui';
import {
  type AutoPlanLabels,
  buildSmartAutoPlan,
  computeOrganizerLayout,
  type OrganizerPlan,
} from './organizer';

export function autoPlanLabelsFromTr(): AutoPlanLabels {
  return {
    autoName: tr('organizer.autoName'),
    categories: {
      text: tr('organizer.categories.text'),
      checklist: tr('organizer.categories.checklist'),
      image: tr('organizer.categories.image'),
      pdf: tr('organizer.categories.pdf'),
      docx: tr('organizer.categories.docx'),
      file: tr('organizer.categories.file'),
      link: tr('organizer.categories.link'),
      code: tr('organizer.categories.code'),
      table: tr('organizer.categories.table'),
      ink: tr('organizer.categories.ink'),
      miniapp: tr('organizer.categories.miniapp'),
    },
    visualsGroup: tr('organizer.presets.visualsGroup'),
    notesTasksGroup: tr('organizer.presets.notesTasksGroup'),
    filesGroup: tr('organizer.presets.filesGroup'),
    codeTablesGroup: tr('organizer.presets.codeTablesGroup'),
    toolsGroup: tr('organizer.presets.toolsGroup'),
  };
}

const FRAME_PAD = 28;

/** Commit any OrganizerPlan in a single undoable transaction and fit camera smoothly. */
export function commitOrganizerPlan(
  services: AppServices,
  plan: OrganizerPlan,
  options: { targetIds?: readonly BlockId[]; autoLabel?: boolean; sections?: boolean } = {},
): number {
  const { blocks, placements } = services.store.getState();
  const result = computeOrganizerLayout(blocks, placements, plan, {
    targetIds: options.targetIds,
  });
  const changes = [];
  const nextRects = [];
  for (const [id, pos] of result.positions) {
    const current = placements.get(id);
    if (!current) continue;
    const updated = { ...current, x: pos.x, y: pos.y };
    changes.push(placementChange(current, updated));
    nextRects.push(placementRect(updated));
  }
  if (changes.length === 0) return 0;
  const pad = FRAME_PAD;
  const sections =
    options.sections === false
      ? []
      : result.zoneRects
          .filter((z) => z.w > 0 && z.h > 0)
          .map((z) => ({
            x: z.x - pad,
            y: z.y - pad,
            w: z.w + pad * 2,
            h: z.h + pad * 2,
            title: z.name,
          }));
  const frameChanges = services.commands.autoFrameChanges(sections, !options.targetIds);
  services.store.commit('arrange', [...frameChanges, ...changes]);
  useUi.getState().setView('canvas');
  const bounds = unionRects(nextRects);
  if (bounds) cameraStore.fit(bounds, { maxZoom: 1 });
  const activeZones = [...result.assignments.values()].filter((list) => list.length > 0).length;
  useUi.getState().toast({
    message: options.autoLabel
      ? tr('organizer.autoApplied', { count: changes.length, zones: Math.max(1, activeZones) })
      : tr('organizer.applied', { count: changes.length }),
    tone: 'success',
    action: { label: tr('common.undo'), run: () => services.store.undo() },
  });
  return changes.length;
}

/** One-click extraordinary auto-organizer: builds the tailored 2D layout and applies it immediately. */
export function runSmartAutoOrganize(
  services: AppServices,
  options: { targetIds?: readonly BlockId[] } = {},
): number {
  const { blocks, placements } = services.store.getState();
  const plan = buildSmartAutoPlan(blocks, placements, autoPlanLabelsFromTr(), {
    targetIds: options.targetIds,
  });
  const count = commitOrganizerPlan(services, plan, {
    targetIds: options.targetIds,
    autoLabel: true,
  });
  if (count === 0) {
    useUi.getState().toast({ message: tr('organizer.nothingToOrganize'), tone: 'info' });
  }
  return count;
}

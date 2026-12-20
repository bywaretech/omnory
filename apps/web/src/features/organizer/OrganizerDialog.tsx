import { type ColorTag, LOCAL_LIMITS } from '@omnory/domain';
import { Button, Dialog, IconButton } from '@omnory/ui';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  LayoutDashboard,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDoc, useServices } from '../../app/services';
import { useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { autoPlanLabelsFromTr, commitOrganizerPlan } from './auto-organize';
import {
  ALL_ORGANIZER_CATEGORIES,
  buildSmartAutoPlan,
  computeOrganizerLayout,
  loadSavedOrganizerPlans,
  normalizeRows,
  type OrganizerCategory,
  type OrganizerPlan,
  type OrganizerSort,
  type OrganizerZone,
  saveOrganizerPlans,
  starterPlans,
} from './organizer';

const COLOR_OPTIONS: (ColorTag | null)[] = [null, 'red', 'amber', 'green', 'blue', 'violet'];

export default function OrganizerDialog() {
  const t = useT();
  const services = useServices();
  const blocks = useDoc((s) => s.blocks);
  const placements = useDoc((s) => s.placements);
  const selection = useUi((s) => s.selection);

  const builtIn = useMemo(
    () =>
      starterPlans({
        visualDocs: t('organizer.presets.visualDocs'),
        columnsByType: t('organizer.presets.columnsByType'),
        projectHub: t('organizer.presets.projectHub'),
        images: t('organizer.categories.image'),
        notes: t('organizer.categories.text'),
        files: t('organizer.presets.filesGroup'),
        linksCode: t('organizer.presets.linksCodeGroup'),
        miniapps: t('organizer.categories.miniapp'),
        drawings: t('organizer.presets.visualsGroup'),
      }),
    [t],
  );

  const [scope, setScope] = useState<'all' | 'selection'>(selection.size > 1 ? 'selection' : 'all');
  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const targetIds = useMemo(
    () => (scope === 'selection' && selection.size > 0 ? [...selection] : undefined),
    [scope, selection],
  );

  const [savedPlans, setSavedPlans] = useState<OrganizerPlan[]>(() =>
    loadSavedOrganizerPlans(services.settings.organizerPlans),
  );
  const persistPlans = (next: OrganizerPlan[]) => {
    saveOrganizerPlans(next);
    void services.updateSettings({
      organizerPlans: next as unknown as Record<string, unknown>[],
      prefsUpdatedAt: Date.now(),
    });
  };
  const allPresets = useMemo(() => [...savedPlans, ...builtIn], [savedPlans, builtIn]);

  const [plan, setPlan] = useState<OrganizerPlan>(() => {
    const initial =
      savedPlans[0] ??
      buildSmartAutoPlan(blocks, placements, autoPlanLabelsFromTr(), {
        targetIds: selection.size > 1 ? [...selection] : undefined,
      });
    return structuredClone(initial);
  });
  const [selectedZoneId, setSelectedZoneId] = useState<string>(() => plan.zones[0]?.id ?? '');

  const preview = useMemo(
    () => computeOrganizerLayout(blocks, placements, plan, { targetIds }),
    [blocks, placements, plan, targetIds],
  );

  const selectedZone = plan.zones.find((z) => z.id === selectedZoneId) ?? plan.zones[0] ?? null;

  const rows = useMemo(() => {
    const grouped = new Map<number, OrganizerZone[]>();
    for (const z of plan.zones) {
      const list = grouped.get(z.row) ?? [];
      list.push(z);
      grouped.set(z.row, list);
    }
    return [...grouped.entries()].sort(([a], [b]) => a - b);
  }, [plan.zones]);

  const updateZone = (id: string, patch: Partial<OrganizerZone>) => {
    setPlan((prev) => ({
      ...prev,
      zones: prev.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
    }));
  };

  const toggleKind = (id: string, kind: OrganizerCategory) => {
    const zone = plan.zones.find((z) => z.id === id);
    if (!zone) return;
    const has = zone.kinds.includes(kind);
    const next = has ? zone.kinds.filter((k) => k !== kind) : [...zone.kinds, kind];
    updateZone(id, { kinds: next });
  };

  const addZone = (row: number) => {
    const id = `z-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const next: OrganizerZone = {
      id,
      name: t('organizer.newZoneName', { index: plan.zones.length + 1 }),
      row,
      kinds: ['text'],
      columns: 2,
    };
    setPlan((prev) => ({ ...prev, zones: [...prev.zones, next] }));
    setSelectedZoneId(id);
  };

  const removeZone = (id: string) => {
    setPlan((prev) => {
      const remaining = normalizeRows(prev.zones.filter((z) => z.id !== id));
      if (selectedZoneId === id) setSelectedZoneId(remaining[0]?.id ?? '');
      return { ...prev, zones: remaining };
    });
  };

  const moveZoneHorizontal = (id: string, delta: -1 | 1) => {
    setPlan((prev) => {
      const target = prev.zones.find((z) => z.id === id);
      if (!target) return prev;
      const inRow = prev.zones.filter((z) => z.row === target.row);
      const pos = inRow.findIndex((z) => z.id === id);
      const swapPos = pos + delta;
      if (swapPos < 0 || swapPos >= inRow.length) return prev;
      const other = inRow[swapPos]!;
      const idxA = prev.zones.findIndex((z) => z.id === id);
      const idxB = prev.zones.findIndex((z) => z.id === other.id);
      const copy = [...prev.zones];
      copy[idxA] = other;
      copy[idxB] = target;
      return { ...prev, zones: copy };
    });
  };

  const moveZoneVertical = (id: string, delta: -1 | 1) => {
    setPlan((prev) => {
      const target = prev.zones.find((z) => z.id === id);
      if (!target) return prev;
      const nextRow = Math.max(0, target.row + delta);
      const updated = prev.zones.map((z) => (z.id === id ? { ...z, row: nextRow } : z));
      return { ...prev, zones: normalizeRows(updated) };
    });
  };

  const selectPreset = (presetId: string) => {
    const found = allPresets.find((p) => p.id === presetId);
    if (!found) return;
    const clone = structuredClone(found);
    setPlan(clone);
    setSelectedZoneId(clone.zones[0]?.id ?? '');
  };

  const startBlank = () => {
    const first: OrganizerZone = {
      id: `z-${Date.now().toString(36)}`,
      name: t('organizer.categories.image'),
      row: 0,
      kinds: ['image'],
      columns: 2,
    };
    setPlan({
      id: `custom-${Date.now().toString(36)}`,
      name: t('organizer.customName'),
      sort: 'recent',
      cardGap: 24,
      zoneGap: 96,
      zones: [first],
    });
    setSelectedZoneId(first.id);
  };

  const commitSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const replacing = savedPlans.some((p) => p.name === trimmed);
    if (!replacing && savedPlans.length >= LOCAL_LIMITS.organizerLayouts) {
      useUi.getState().toast({
        message: t('organizer.presetLimit', { count: LOCAL_LIMITS.organizerLayouts }),
        tone: 'danger',
      });
      return;
    }
    const saved: OrganizerPlan = {
      ...structuredClone(plan),
      id: `saved-${Date.now().toString(36)}`,
      name: trimmed,
    };
    const next = [saved, ...savedPlans.filter((p) => p.name !== trimmed)];
    setSavedPlans(next);
    persistPlans(next);
    setPlan(structuredClone(saved));
    setPresetName('');
    setSavingPreset(false);
    useUi.getState().toast({ message: t('organizer.presetSaved'), tone: 'success' });
  };

  const deleteSavedPreset = (id: string) => {
    const next = savedPlans.filter((p) => p.id !== id);
    setSavedPlans(next);
    persistPlans(next);
  };

  const generateSmartAuto = () => {
    const autoPlan = buildSmartAutoPlan(blocks, placements, autoPlanLabelsFromTr(), { targetIds });
    setPlan(autoPlan);
    setSelectedZoneId(autoPlan.zones[0]?.id ?? '');
  };

  const applySmartAutoNow = () => {
    const autoPlan = buildSmartAutoPlan(blocks, placements, autoPlanLabelsFromTr(), { targetIds });
    if (commitOrganizerPlan(services, autoPlan, { targetIds, autoLabel: true }) > 0) {
      useUi.getState().closeDialog();
    }
  };

  const apply = () => {
    if (preview.positions.size === 0) return;
    if (
      commitOrganizerPlan(services, plan, {
        targetIds,
        autoLabel: plan.id === 'auto-smart',
      }) > 0
    ) {
      useUi.getState().closeDialog();
    }
  };

  const totalMatched = preview.positions.size;
  const maxRow = rows.length > 0 ? rows[rows.length - 1]![0] : -1;
  const isCustomSaved = savedPlans.some((p) => p.id === plan.id);

  return (
    <Dialog
      open
      onClose={() => useUi.getState().closeDialog()}
      size="xl"
      className="organizer-dialog app-window"
      title={t('organizer.title')}
      description={t('organizer.description')}
      headerActions={
        <IconButton
          label={t('common.close')}
          icon={<X size={16} />}
          onClick={() => useUi.getState().closeDialog()}
        />
      }
      footer={
        <div className="organizer-footer">
          <div className="organizer-footer-meta">
            <div className="organizer-scope" role="radiogroup" aria-label={t('organizer.scope')}>
              <button
                type="button"
                role="radio"
                aria-checked={scope === 'all'}
                className="organizer-scope-btn"
                onClick={() => setScope('all')}
              >
                {t('organizer.scopeAll')}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={scope === 'selection'}
                disabled={selection.size === 0}
                className="organizer-scope-btn"
                onClick={() => setScope('selection')}
              >
                {t('organizer.scopeSelection', { count: selection.size })}
              </button>
            </div>
            <span className="organizer-summary">
              {t('organizer.summary', { count: totalMatched, zones: plan.zones.length })}
              {preview.overflow.length > 0
                ? ` · ${t('organizer.overflowCount', { count: preview.overflow.length })}`
                : ''}
            </span>
          </div>
          <div className="organizer-footer-actions">
            <Button variant="ghost" onClick={() => useUi.getState().closeDialog()}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="ghost"
              icon={<Wand2 size={15} />}
              disabled={totalMatched === 0}
              onClick={applySmartAutoNow}
            >
              {t('organizer.autoQuickApply')}
            </Button>
            <Button
              variant="primary"
              icon={<Sparkles size={15} />}
              disabled={totalMatched === 0}
              onClick={apply}
            >
              {t('organizer.apply')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="organizer-topbar">
        <div className="organizer-presets">
          <Button
            size="sm"
            variant="primary"
            icon={<Wand2 size={14} />}
            onClick={generateSmartAuto}
          >
            {t('organizer.autoGenerate')}
          </Button>
          <label className="organizer-inline-field">
            <span>{t('organizer.layoutLabel')}</span>
            <select
              className="ui-select"
              value={allPresets.some((p) => p.id === plan.id) ? plan.id : ''}
              onChange={(e) => selectPreset(e.target.value)}
            >
              {!allPresets.some((p) => p.id === plan.id) && <option value="">{plan.name}</option>}
              {savedPlans.length > 0 && (
                <optgroup label={t('organizer.savedGroup')}>
                  {savedPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={t('organizer.templatesGroup')}>
                {builtIn.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {isCustomSaved && (
            <IconButton
              label={t('organizer.deletePreset')}
              icon={<Trash2 size={14} />}
              onClick={() => deleteSavedPreset(plan.id)}
            />
          )}
          <Button size="sm" variant="ghost" onClick={startBlank}>
            {t('organizer.blank')}
          </Button>
          {savingPreset ? (
            <form
              className="organizer-save-form"
              onSubmit={(e) => {
                e.preventDefault();
                commitSavePreset();
              }}
            >
              <input
                className="ui-input"
                autoFocus
                placeholder={t('organizer.presetPlaceholder')}
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
              />
              <Button size="sm" variant="primary" type="submit">
                {t('common.save')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSavingPreset(false)}>
                {t('common.cancel')}
              </Button>
            </form>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              icon={<BookmarkPlus size={14} />}
              onClick={() => setSavingPreset(true)}
            >
              {t('organizer.savePreset')}
            </Button>
          )}
        </div>
        <label className="organizer-inline-field">
          <span>{t('organizer.sortLabel')}</span>
          <select
            className="ui-select"
            value={plan.sort}
            onChange={(e) =>
              setPlan((prev) => ({ ...prev, sort: e.target.value as OrganizerSort }))
            }
          >
            <option value="recent">{t('organizer.sort.recent')}</option>
            <option value="oldest">{t('organizer.sort.oldest')}</option>
            <option value="title">{t('organizer.sort.title')}</option>
            <option value="size">{t('organizer.sort.size')}</option>
          </select>
        </label>
      </div>

      <div className="organizer-body">
        <section className="organizer-map" aria-label={t('organizer.mapLabel')}>
          <div className="organizer-map-head">
            <span className="organizer-section-label">
              <LayoutDashboard size={13} aria-hidden="true" /> {t('organizer.mapLabel')}
            </span>
            <Button
              size="sm"
              variant="ghost"
              icon={<Plus size={14} />}
              onClick={() => addZone(maxRow + 1)}
            >
              {t('organizer.addRow')}
            </Button>
          </div>

          <div className="organizer-rows">
            {rows.map(([rowIdx, rowZones], visualRow) => (
              <div key={rowIdx} className="organizer-row">
                <div className="organizer-row-head">
                  <span>{t('organizer.rowLabel', { index: visualRow + 1 })}</span>
                  <button
                    type="button"
                    className="organizer-row-add"
                    onClick={() => addZone(rowIdx)}
                  >
                    <Plus size={12} aria-hidden="true" /> {t('organizer.addZoneHere')}
                  </button>
                </div>
                <div className="organizer-row-zones">
                  {rowZones.map((zone, colIdx) => {
                    const count = preview.assignments.get(zone.id)?.length ?? 0;
                    const active = selectedZone?.id === zone.id;
                    return (
                      <div
                        key={zone.id}
                        role="button"
                        tabIndex={0}
                        className="organizer-zone-card"
                        data-active={active || undefined}
                        onClick={() => setSelectedZoneId(zone.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedZoneId(zone.id);
                          }
                        }}
                      >
                        <div className="organizer-zone-card-head">
                          <strong>{zone.name || t('organizer.untitledZone')}</strong>
                          <span className="organizer-count">{count}</span>
                        </div>
                        <div className="organizer-zone-pills">
                          {zone.kinds.map((k) => (
                            <span key={k} className="organizer-pill">
                              {t(`organizer.categories.${k}`)}
                            </span>
                          ))}
                          {zone.tagFilter?.trim() && (
                            <span className="organizer-pill organizer-pill-tag">
                              #{zone.tagFilter.trim().replace(/^#/, '')}
                            </span>
                          )}
                          {zone.colorFilter && (
                            <span
                              className="organizer-pill-color"
                              data-color={zone.colorFilter}
                              aria-label={zone.colorFilter}
                            />
                          )}
                        </div>
                        <div className="organizer-zone-moves" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            aria-label={t('organizer.moveLeft')}
                            disabled={colIdx === 0}
                            onClick={() => moveZoneHorizontal(zone.id, -1)}
                          >
                            <ArrowLeft size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label={t('organizer.moveRight')}
                            disabled={colIdx === rowZones.length - 1}
                            onClick={() => moveZoneHorizontal(zone.id, 1)}
                          >
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label={t('organizer.moveUp')}
                            disabled={rowIdx === 0}
                            onClick={() => moveZoneVertical(zone.id, -1)}
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label={t('organizer.moveDown')}
                            onClick={() => moveZoneVertical(zone.id, 1)}
                          >
                            <ArrowDown size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {preview.overflow.length > 0 && (
              <div className="organizer-overflow-note">
                {t('organizer.overflowHint', { count: preview.overflow.length })}
              </div>
            )}
          </div>
        </section>

        <aside className="organizer-editor" aria-label={t('organizer.zoneEditor')}>
          {selectedZone ? (
            <>
              <div className="organizer-editor-head">
                <span className="organizer-section-label">{t('organizer.zoneEditor')}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Trash2 size={13} />}
                  disabled={plan.zones.length <= 1}
                  onClick={() => removeZone(selectedZone.id)}
                >
                  {t('common.delete')}
                </Button>
              </div>

              <label className="ui-field">
                <span className="ui-label">{t('organizer.zoneName')}</span>
                <input
                  className="ui-input"
                  value={selectedZone.name}
                  onChange={(e) => updateZone(selectedZone.id, { name: e.target.value })}
                />
              </label>

              <div className="ui-field">
                <span className="ui-label">{t('organizer.zoneKinds')}</span>
                <div className="organizer-kind-grid">
                  {ALL_ORGANIZER_CATEGORIES.map((kind) => {
                    const checked = selectedZone.kinds.includes(kind);
                    return (
                      <button
                        key={kind}
                        type="button"
                        className="organizer-kind-chip"
                        aria-pressed={checked}
                        onClick={() => toggleKind(selectedZone.id, kind)}
                      >
                        {t(`organizer.categories.${kind}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="ui-field">
                <span className="ui-label">{t('organizer.tagFilter')}</span>
                <input
                  className="ui-input"
                  placeholder="#campanha"
                  value={selectedZone.tagFilter ?? ''}
                  onChange={(e) => updateZone(selectedZone.id, { tagFilter: e.target.value })}
                />
              </label>

              <div className="ui-field">
                <span className="ui-label">{t('organizer.colorFilter')}</span>
                <div className="organizer-colors">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c ?? 'any'}
                      type="button"
                      className="organizer-color-btn"
                      data-color={c ?? 'any'}
                      aria-pressed={(selectedZone.colorFilter ?? null) === c}
                      aria-label={c ?? t('organizer.anyColor')}
                      onClick={() => updateZone(selectedZone.id, { colorFilter: c })}
                    >
                      {c === null ? '×' : ''}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ui-field">
                <span className="ui-label">{t('organizer.columnsLabel')}</span>
                <div className="organizer-cols-strip">
                  {[0, 1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="organizer-col-btn"
                      aria-pressed={selectedZone.columns === n}
                      onClick={() => updateZone(selectedZone.id, { columns: n })}
                    >
                      {n === 0 ? t('organizer.columnsAuto') : `${n}`}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <p className="ui-hint">{t('organizer.emptyZone')}</p>
          )}
        </aside>
      </div>
    </Dialog>
  );
}

import type { BlockId, Placement } from '@omnory/domain';
import { Button } from '@omnory/ui';
import { useServices } from '../../app/services';
import { useT } from '../../i18n';

export function Dimensions({
  placement,
  id,
  locked,
}: {
  placement: Placement;
  id: BlockId;
  locked: boolean;
}) {
  const services = useServices();
  const t = useT();
  return (
    <section className="inspector-section">
      <h3>{t('inspector.dimensions')}</h3>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          const data = new FormData(event.currentTarget);
          const w = Number(data.get('width'));
          const h = Number(data.get('height'));
          if (![w, h].every((v) => Number.isFinite(v) && v >= 48 && v <= 10_000)) return;
          services.commands.resize(id, { w, h, ...(placement.autoHeight ? { minH: h } : {}) });
        }}
      >
        <label className="ui-field">
          <span className="ui-label">{t('inspector.width')}</span>
          <input
            className="ui-input"
            name="width"
            type="number"
            min={48}
            max={10000}
            step={1}
            defaultValue={Math.round(placement.w)}
            required
            disabled={locked}
          />
        </label>
        <label className="ui-field">
          <span className="ui-label">
            {t(placement.autoHeight ? 'inspector.minHeight' : 'inspector.height')}
          </span>
          <input
            className="ui-input"
            name="height"
            type="number"
            min={48}
            max={10000}
            step={1}
            defaultValue={Math.max(48, Math.round(placement.minH ?? placement.h))}
            required
            disabled={locked}
          />
        </label>
        <div className="inspector-actions">
          <Button type="submit" size="sm" disabled={locked}>
            {t('common.apply')}
          </Button>
          {placement.autoHeight && placement.minH !== null && (
            <Button size="sm" disabled={locked} onClick={() => services.commands.resetHeight(id)}>
              {t('inspector.autoHeight')}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

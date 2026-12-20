import {
  type ButtonHTMLAttributes,
  type ReactNode,
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { shortcutParts } from './shortcut';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className="ui-btn"
      data-variant={variant}
      data-size={size}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export function Kbd({ shortcut }: { shortcut: string }) {
  return (
    <kbd className="ui-kbd" aria-hidden="true">
      {shortcutParts(shortcut).map((part, i) => (
        <span key={i}>{part}</span>
      ))}
    </kbd>
  );
}

type Side = 'top' | 'bottom' | 'left' | 'right';

export function Tooltip({
  label,
  shortcut,
  side = 'top',
  children,
}: {
  label: string;
  shortcut?: string;
  side?: Side;
  children: (props: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onFocus: () => void;
    onBlur: () => void;
    ref: (el: HTMLElement | null) => void;
  }) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  }, []);
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setOpen(false);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const a = anchor.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    const gap = 8;
    let x = a.left + a.width / 2 - t.width / 2;
    let y = a.top - t.height - gap;
    if (side === 'bottom') y = a.bottom + gap;
    if (side === 'left') {
      x = a.left - t.width - gap;
      y = a.top + a.height / 2 - t.height / 2;
    }
    if (side === 'right') {
      x = a.right + gap;
      y = a.top + a.height / 2 - t.height / 2;
    }
    setPos({
      x: Math.max(8, Math.min(window.innerWidth - t.width - 8, x)),
      y: Math.max(8, Math.min(window.innerHeight - t.height - 8, y)),
    });
  }, [open, side]);

  return (
    <>
      {children({
        onPointerEnter: () => show(450),
        onPointerLeave: hide,
        onFocus: () => show(200),
        onBlur: hide,
        ref: (el) => {
          anchor.current = el;
        },
      })}
      {open &&
        createPortal(
          <div
            ref={tip}
            className="ui-tooltip"
            role="presentation"
            style={{ left: pos?.x ?? -9999, top: pos?.y ?? -9999 }}
          >
            {label}
            {shortcut && <Kbd shortcut={shortcut} />}
          </div>,
          document.body,
        )}
    </>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  active?: boolean;
  pressed?: boolean;
  size?: 'sm' | 'md';
  tooltipSide?: Side;
}

export function IconButton({
  label,
  icon,
  shortcut,
  active,
  pressed,
  size = 'md',
  tooltipSide,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  ...rest
}: IconButtonProps) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={tooltipSide}>
      {(tip) => (
        <button
          ref={tip.ref}
          type="button"
          className="ui-icon-btn"
          aria-label={label}
          aria-pressed={pressed}
          aria-keyshortcuts={shortcut ? shortcut.replace(/mod/gi, 'Control') : undefined}
          data-active={active}
          data-size={size}
          onPointerEnter={(e) => {
            tip.onPointerEnter();
            onPointerEnter?.(e);
          }}
          onPointerLeave={(e) => {
            tip.onPointerLeave();
            onPointerLeave?.(e);
          }}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) tip.onFocus();
            onFocus?.(e);
          }}
          onBlur={(e) => {
            tip.onBlur();
            onBlur?.(e);
          }}
          {...rest}
        >
          {icon}
        </button>
      )}
    </Tooltip>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  size = 'md',
  placement = 'center',
  footer,
  headerActions,
  children,
  className,
  labelledBy,
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  size?: 'md' | 'lg' | 'xl';
  placement?: 'center' | 'top';
  footer?: ReactNode;
  headerActions?: ReactNode;
  children?: ReactNode;
  className?: string;
  labelledBy?: string;
  initialFocus?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const restore = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      restore.current = document.activeElement;
      dialog.showModal();
      const target = initialFocus ? dialog.querySelector<HTMLElement>(initialFocus) : null;
      target?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      if (restore.current instanceof HTMLElement && restore.current.isConnected)
        restore.current.focus({ preventScroll: true });
    }
  }, [open, initialFocus]);

  return (
    <dialog
      ref={ref}
      className={`ui-dialog ${className ?? ''}`}
      data-size={size}
      data-placement={placement}
      aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
      aria-describedby={description ? descId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented)
          return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          const inside =
            event.clientX >= r.left &&
            event.clientX <= r.right &&
            event.clientY >= r.top &&
            event.clientY <= r.bottom;
          if (!inside) onClose();
        }
      }}
    >
      {open && (
        <div className="ui-dialog-inner">
          {(title || description || headerActions) && (
            <header className="ui-dialog-header">
              <div style={{ flex: 1, minWidth: 0 }}>
                {title && <h2 id={titleId}>{title}</h2>}
                {description && <p id={descId}>{description}</p>}
              </div>
              {headerActions && <div className="ui-dialog-header-actions">{headerActions}</div>}
            </header>
          )}
          {children}
          {footer && <footer className="ui-dialog-footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export interface MenuItemSpec {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

export interface SwatchSpec {
  id: string;
  label: string;
  swatch: ReactNode;
  checked: boolean;
  onSelect: () => void;
}

export type MenuEntry =
  | MenuItemSpec
  | { separator: true; id: string }
  | { heading: string; id: string }
  | { swatches: SwatchSpec[]; id: string; label: string };

const isItem = (entry: MenuEntry): entry is MenuItemSpec => 'onSelect' in entry;

export function MenuList({
  entries,
  at,
  onClose,
  label,
  align = 'start',
}: {
  entries: readonly MenuEntry[];
  at: { x: number; y: number; anchorBottom?: number; anchorRight?: number };
  onClose: () => void;
  label: string;
  align?: 'start' | 'end';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const items = entries.filter(isItem);
  const [active, setActive] = useState(() => items.findIndex((i) => !i.disabled));
  const [pos, setPos] = useState({ x: at.x, y: at.y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let x = align === 'end' && at.anchorRight !== undefined ? at.anchorRight - r.width : at.x;
    let y = at.y;
    if (x + r.width > window.innerWidth - 8) x = window.innerWidth - r.width - 8;
    if (y + r.height > window.innerHeight - 8)
      y = Math.max(
        8,
        at.anchorBottom !== undefined
          ? at.y - r.height - (at.anchorBottom - at.y)
          : window.innerHeight - r.height - 8,
      );
    setPos({ x: Math.max(8, x), y: Math.max(8, y) });
    el.focus();
  }, [at.x, at.y, at.anchorBottom, at.anchorRight, align]);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onBlur = () => onClose();
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [onClose]);

  const select = (item: MenuItemSpec | undefined) => {
    if (!item || item.disabled) return;
    onClose();
    item.onSelect();
  };

  const move = (delta: number) => {
    if (items.length === 0) return;
    let next = active;
    for (let i = 0; i < items.length; i++) {
      next = (next + delta + items.length) % items.length;
      if (!items[next]!.disabled) break;
    }
    setActive(next);
  };

  return createPortal(
    <div
      ref={ref}
      className="ui-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'ArrowDown') move(1);
        else if (event.key === 'ArrowUp') move(-1);
        else if (event.key === 'Home') setActive(0);
        else if (event.key === 'End') setActive(items.length - 1);
        else if (event.key === 'Enter' || event.key === ' ') select(items[active]);
        else if (event.key === 'Escape' || event.key === 'Tab') onClose();
        else return;
        event.preventDefault();
      }}
    >
      {entries.map((entry) => {
        if ('separator' in entry)
          return <div key={entry.id} className="ui-menu-sep" role="separator" />;
        if ('heading' in entry)
          return (
            <div key={entry.id} className="ui-menu-heading" role="presentation">
              {entry.heading}
            </div>
          );
        if ('swatches' in entry) {
          return (
            <div key={entry.id} className="ui-menu-swatches" role="group" aria-label={entry.label}>
              {entry.swatches.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={swatch.checked}
                  aria-label={swatch.label}
                  title={swatch.label}
                  tabIndex={-1}
                  className="ui-menu-swatch"
                  onClick={() => {
                    onClose();
                    swatch.onSelect();
                  }}
                >
                  {swatch.swatch}
                </button>
              ))}
            </div>
          );
        }
        const index = items.indexOf(entry);
        return (
          <button
            key={entry.id}
            type="button"
            role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={entry.checked}
            aria-disabled={entry.disabled}
            tabIndex={-1}
            className="ui-menu-item"
            data-danger={entry.danger}
            data-highlighted={index === active}
            onPointerMove={() => setActive(index)}
            onClick={() => select(entry)}
          >
            {entry.icon}
            <span className="ui-menu-label">{entry.label}</span>
            {entry.checked && <span aria-hidden="true">✓</span>}
            {entry.shortcut && <Kbd shortcut={entry.shortcut} />}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

export function MenuButton({
  label,
  icon,
  entries,
  align = 'start',
  shortcut,
  children,
}: {
  label: string;
  icon?: ReactNode;
  entries: readonly MenuEntry[] | (() => readonly MenuEntry[]);
  align?: 'start' | 'end';
  shortcut?: string;
  children?: ReactNode;
}) {
  const [at, setAt] = useState<{
    x: number;
    y: number;
    anchorBottom: number;
    anchorRight: number;
  } | null>(null);
  const ref = useRef<HTMLButtonElement | null>(null);
  const open = () => {
    const r = ref.current!.getBoundingClientRect();
    setAt({ x: r.left, y: r.bottom + 6, anchorBottom: r.bottom, anchorRight: r.right });
  };
  const close = useCallback(() => {
    setAt(null);
    ref.current?.focus({ preventScroll: true });
  }, []);
  const list = typeof entries === 'function' ? (at ? entries() : []) : entries;
  return (
    <>
      {children ? (
        <button
          ref={ref}
          type="button"
          className="ui-btn"
          data-variant="ghost"
          aria-haspopup="menu"
          aria-expanded={at !== null}
          onClick={() => (at ? close() : open())}
        >
          {icon}
          {children}
        </button>
      ) : (
        <Tooltip label={label} shortcut={shortcut}>
          {(tip) => (
            <button
              ref={(el) => {
                ref.current = el;
                tip.ref(el);
              }}
              type="button"
              className="ui-icon-btn"
              aria-label={label}
              aria-haspopup="menu"
              aria-expanded={at !== null}
              data-active={at !== null}
              onPointerEnter={tip.onPointerEnter}
              onPointerLeave={tip.onPointerLeave}
              onBlur={tip.onBlur}
              onClick={() => {
                tip.onPointerLeave();
                if (at) close();
                else open();
              }}
            >
              {icon}
            </button>
          )}
        </Tooltip>
      )}
      {at && <MenuList entries={list} at={at} onClose={close} label={label} align={align} />}
    </>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  iconsOnly,
}: {
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
  iconsOnly?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="ui-segmented" role="radiogroup" aria-label={label} data-icons={iconsOnly}>
      {options.map((option, i) => {
        const checked = option.value === value;
        const button = (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={iconsOnly ? option.label : undefined}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              const delta =
                event.key === 'ArrowRight' || event.key === 'ArrowDown'
                  ? 1
                  : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                    ? -1
                    : 0;
              if (!delta) return;
              event.preventDefault();
              const next = (i + delta + options.length) % options.length;
              onChange(options[next]!.value);
              refs.current[next]?.focus();
            }}
          >
            {option.icon}
            {!iconsOnly && option.label}
          </button>
        );
        return iconsOnly ? (
          <Tooltip key={option.value} label={option.label}>
            {(tip) => (
              <span
                ref={tip.ref}
                onPointerEnter={tip.onPointerEnter}
                onPointerLeave={tip.onPointerLeave}
                style={{ display: 'inline-flex' }}
              >
                {button}
              </span>
            )}
          </Tooltip>
        ) : (
          button
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      className="ui-switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    />
  );
}

export function Progress({ value, label }: { value: number | null; label: string }) {
  return (
    <div
      className="ui-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value * 100)}
      data-indeterminate={value === null}
    >
      <div style={value === null ? undefined : { width: `${Math.max(2, value * 100)}%` }} />
    </div>
  );
}

export function Callout({
  tone = 'info',
  icon,
  children,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="ui-callout" data-tone={tone} role={tone === 'danger' ? 'alert' : undefined}>
      {icon}
      <div>{children}</div>
    </div>
  );
}

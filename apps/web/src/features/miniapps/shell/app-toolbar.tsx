import type { ReactNode } from 'react';

export function AppToolbar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ma-toolbar" role="toolbar" aria-label={label}>
      {children}
    </div>
  );
}

export function ToolbarGroup({ children, end = false }: { children: ReactNode; end?: boolean }) {
  return <div className={`ma-toolbar-group${end ? ' is-end' : ''}`}>{children}</div>;
}

export function ToolbarButton({
  icon,
  label,
  onClick,
  disabled,
  showLabel = false,
  pressed,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  showLabel?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ma-tool${showLabel ? ' has-label' : ''}`}
      aria-label={showLabel ? undefined : label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      {showLabel && <span>{label}</span>}
    </button>
  );
}

export function ToolbarFileButton({
  icon,
  label,
  accept,
  multiple,
  disabled,
  onFiles,
}: {
  icon: ReactNode;
  label: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <label className={`ma-tool has-label${disabled ? ' is-disabled' : ''}`} title={label}>
      {icon}
      <span>{label}</span>
      <input
        type="file"
        className="sr-only"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

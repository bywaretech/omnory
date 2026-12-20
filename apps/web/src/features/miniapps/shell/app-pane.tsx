import type { ReactNode } from 'react';

export function AppPane({
  title,
  meta,
  actions,
  children,
  tone,
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  tone?: 'error' | 'success';
}) {
  return (
    <section className="ma-pane" data-tone={tone}>
      <header className="ma-pane-header">
        <h3 className="ma-pane-title">{title}</h3>
        {meta && <span className="ma-pane-meta">{meta}</span>}
        {actions && <span className="ma-pane-actions">{actions}</span>}
      </header>
      {children}
    </section>
  );
}

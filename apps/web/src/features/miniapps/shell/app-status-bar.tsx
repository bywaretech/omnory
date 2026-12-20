import type { ReactNode } from 'react';

export function AppStatusBar({ start, end }: { start?: ReactNode; end?: ReactNode }) {
  return (
    <footer className="ma-statusbar">
      <div className="ma-statusbar-start">{start}</div>
      <div className="ma-statusbar-end" aria-live="polite">
        {end}
      </div>
    </footer>
  );
}

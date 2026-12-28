import type { ReactNode } from 'react';
import { useBack } from './back';

export function Screen({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  useBack(onBack);
  return (
    <main className="screen">
      <header className="screen-head">
        <button className="btn quiet" onClick={onBack} aria-label="Back">
          ‹ Back
        </button>
        <h1>{title}</h1>
      </header>
      {children}
    </main>
  );
}

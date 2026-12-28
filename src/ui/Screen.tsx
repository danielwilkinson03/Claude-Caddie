import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useBack } from './back';
import { Icon } from './icons';
import { recall, remember } from './remember';

/** A page opened from somewhere else. It covers the tabs and has a Back button. */
export function Screen({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  useBack(onBack);
  return (
    <main className="screen">
      <header className="screen-head">
        <button className="btn quiet back" onClick={onBack} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>{title}</h1>
      </header>
      {children}
    </main>
  );
}

/** One of the pages in the tab bar. It opens where he left it. */
export function TabScreen({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = main.current!;
    const key = `scroll ${title}`;
    element.scrollTop = Number(recall(key) ?? 0);
    const save = () => remember(key, element.scrollTop);
    element.addEventListener('scroll', save, { passive: true });
    return () => element.removeEventListener('scroll', save);
  }, [title]);
  return (
    <main className="screen tabbed" ref={main}>
      <header className="screen-head">
        <h1>{title}</h1>
        {action}
      </header>
      {children}
    </main>
  );
}

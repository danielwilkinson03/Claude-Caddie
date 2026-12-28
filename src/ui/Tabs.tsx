import { useEffect, useState } from 'react';
import { useBack } from './back';
import { Icon, type IconName } from './icons';

export type Tab = 'home' | 'rounds' | 'stats' | 'clubs' | 'courses';

const TABS: [Tab & IconName, string][] = [
  ['home', 'Home'],
  ['rounds', 'Rounds'],
  ['stats', 'Stats'],
  ['clubs', 'Clubs'],
  ['courses', 'Courses'],
];

export const isTab = (name: string): name is Tab => TABS.some(([tab]) => tab === name);

/** The main menu. It never shows during a round. */
export function Tabs({ current, onOpen }: { current: Tab; onOpen: (tab: Tab) => void }) {
  const typing = useKeyboardOpen();
  return (
    <nav className="tabs" hidden={typing} aria-label="Main menu">
      {current !== 'home' && <BackToHome onBack={() => onOpen('home')} />}
      {TABS.map(([tab, name]) => (
        <button key={tab} aria-current={tab === current ? 'page' : undefined} onClick={() => onOpen(tab)}>
          <span>
            <Icon name={tab} />
          </span>
          {name}
        </button>
      ))}
    </nav>
  );
}

/** The keyboard leaves little room, so the tabs make way for it. Split screen is short too, but nothing is being typed. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let width = 0;
    let tallest = 0;
    const check = () => {
      const height = Math.min(innerHeight, visualViewport?.height ?? innerHeight);
      if (innerWidth !== width) [width, tallest] = [innerWidth, 0]; // The phone was turned.
      tallest = Math.max(tallest, height);
      setOpen(height < tallest - 150 && document.activeElement instanceof HTMLInputElement);
    };
    check();
    addEventListener('resize', check);
    visualViewport?.addEventListener('resize', check);
    return () => {
      removeEventListener('resize', check);
      visualViewport?.removeEventListener('resize', check);
    };
  }, []);
  return open;
}

function BackToHome({ onBack }: { onBack: () => void }) {
  useBack(onBack);
  return null;
}

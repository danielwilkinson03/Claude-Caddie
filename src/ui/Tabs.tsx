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
  return (
    <nav className="tabs" aria-label="Main menu">
      {current !== 'home' && <BackToHome onBack={() => onOpen('home')} />}
      {TABS.map(([tab, name]) => (
        <button key={tab} aria-current={tab === current ? 'page' : undefined} onClick={() => onOpen(tab)}>
          <Icon name={tab} />
          {name}
        </button>
      ))}
    </nav>
  );
}

function BackToHome({ onBack }: { onBack: () => void }) {
  useBack(onBack);
  return null;
}

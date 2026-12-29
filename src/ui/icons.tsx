/** Line drawings that always sit beside a word, so screen readers skip them. */
const PATHS = {
  home: 'M4 11 12 4l8 7v9h-5.5v-6h-5v6H4z',
  rounds: 'M5 4h14v16H5zM5 9h14M9.7 9v11M14.3 9v11',
  stats: 'M4 20h16M7 20v-6M12 20V5M17 20v-9',
  clubs: 'M16 3 10.5 16M10.5 16c-2 0-5.5.6-5.5 2.6C5 20.3 7 21 9 21c1.8 0 2.6-1 3-2.2z',
  courses: 'M9 19V3l9 4-9 4M5 19.5c0-1.2 3-2 7-2s7 .8 7 2-3 2-7 2-7-.8-7-2z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  ask: 'M4 5h16v11h-8l-5 4v-4H4zM8.5 9h7M8.5 12h4',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  mark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0',
  tools: 'M6 21V4l11 4-11 4M14 20a4 4 0 1 0 0-.1',
  score: 'M4 20l1-4L16 5l3 3L8 19zM13.5 7.5l3 3',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden>
    <path d={PATHS[name]} />
  </svg>
);

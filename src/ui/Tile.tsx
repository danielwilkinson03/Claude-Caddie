import type { ReactNode } from 'react';

/** One number with its label. Shows a dash when there is nothing to work it out from. */
export function Tile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="tile">
      {label}
      <b>{value ?? '–'}</b>
    </div>
  );
}

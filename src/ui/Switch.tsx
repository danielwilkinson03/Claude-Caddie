/** One setting that is on or off, with a line on what it does. */
export function Switch({ label, about, on, onChange }: { label: string; about: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button className="btn item switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="grow">
        {label}
        <small className="muted">{about}</small>
      </span>
      <b aria-hidden>{on ? 'On' : 'Off'}</b>
    </button>
  );
}

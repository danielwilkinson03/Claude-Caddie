/** Placeholder until the Claude connection lands. That work replaces this folder; its exports keep these props. */
export interface ClaudeScreenProps {
  roundId: string | null;
  hole: number | null;
  onClose: () => void;
}

export function ClaudeScreen(_props: ClaudeScreenProps) {
  return <div className="notice">Claude isn't connected yet.</div>;
}

export function ClaudeSettings() {
  return null;
}

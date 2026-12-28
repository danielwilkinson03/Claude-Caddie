import { Screen } from '../ui/Screen';

/** Placeholder until the Claude connection lands. That work replaces this folder; its exports keep these props. */
export interface ClaudeScreenProps {
  roundId: string | null;
  hole: number | null;
  onClose: () => void;
}

export function ClaudeScreen({ onClose }: ClaudeScreenProps) {
  return (
    <Screen title="Ask Claude" onBack={onClose}>
      <div className="notice">Claude isn't connected yet.</div>
    </Screen>
  );
}

export function ClaudeSettings() {
  return null;
}

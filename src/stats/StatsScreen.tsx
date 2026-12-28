import { Screen } from '../ui/Screen';

export function StatsScreen({ onBack }: { onBack: () => void; onAskClaude: () => void }) {
  return (
    <Screen title="Stats" onBack={onBack}>
      <p>Your statistics appear here.</p>
    </Screen>
  );
}

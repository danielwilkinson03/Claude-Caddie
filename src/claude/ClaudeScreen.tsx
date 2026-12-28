import { useEffect, useState } from 'react';
import { InAppChat } from './InAppChat';
import { readSecret } from './keyVault';
import { OpenClaudeScreen } from './OpenClaudeScreen';
import './claude.css';

export interface ClaudeScreenProps {
  roundId: string | null;
  hole: number | null;
  onClose: () => void;
}

/** Chat inside this app is a paid extra, so it appears only once an API key has been added in Settings. */
export function ClaudeScreen(props: ClaudeScreenProps) {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  useEffect(() => {
    readSecret('claude-api-key').then(
      (key) => setHasKey(key !== null),
      () => setHasKey(false),
    );
  }, []);
  if (hasKey === null) return null;
  return hasKey ? <InAppChat {...props} /> : <OpenClaudeScreen {...props} />;
}

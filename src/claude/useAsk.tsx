import { useEffect, useRef, useState } from 'react';
import { syncNow, useLink } from './link';
import { openClaude } from './openClaude';
import { useOnline } from './useOnline';

/** Sends the latest golf data, then opens the Claude app with a question typed in. */
export function useAsk() {
  const link = useLink();
  const online = useOnline();
  const [waiting, setWaiting] = useState(false);
  const [unsent, setUnsent] = useState<string | null>(null);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const ask = async (question: string, send: () => Promise<boolean> = () => syncNow()) => {
    setUnsent(null);
    setWaiting(true);
    const sent = await send();
    if (!shown.current) return;
    setWaiting(false);
    if (sent) openClaude(question);
    else setUnsent(question);
  };

  return { ask, waiting, unsent, connected: link.connected, online, canAsk: !!link.connected && online && !waiting };
}

/** Shown when the data couldn't be sent, so that he can decide to ask anyway. */
export function Unsent({ question, missing }: { question: string | null; missing: string }) {
  const link = useLink();
  if (!question) return null;
  return (
    <div className="notice" role="alert">
      <p>
        {link.problem ?? "Couldn't send your golf data."} {missing}
      </p>
      <button className="btn" onClick={() => openClaude(question)}>
        Open Claude anyway
      </button>
    </div>
  );
}

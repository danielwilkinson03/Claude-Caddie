import { useEffect, useRef, useState } from 'react';
import { useGps } from '../gps/gps';
import { useDoc } from '../storage/store';
import type { Round } from '../types';
import { Screen } from '../ui/Screen';
import type { ClaudeScreenProps } from './ClaudeScreen';
import { distancesFromHere } from './distances';
import { syncNow, useLink } from './link';
import { openClaude } from './openClaude';
import { placeOf, SUGGESTIONS } from './prompt';
import { useOnline } from './useOnline';

/** Sends the latest shots and scores, then opens the Claude app with the question typed in. */
export function OpenClaudeScreen({ roundId, hole, onClose }: ClaudeScreenProps) {
  const link = useLink();
  const online = useOnline();
  const round = useDoc('rounds', roundId);
  const place = placeOf(roundId, hole);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [unsent, setUnsent] = useState<string | null>(null);
  const measure = useRef<() => Promise<unknown>>(async () => null);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const ask = async (question: string) => {
    setUnsent(null);
    setWaiting(question);
    const sent = await syncNow(await measure.current().catch(() => null));
    if (!shown.current) return;
    setWaiting(null);
    if (sent) openClaude(question);
    else setUnsent(question);
  };

  const about = round && place === 'finished' ? ` The round is ${round.courseName}, roundId ${round.id}.` : '';
  const now = place === 'playing' ? "I'm playing right now. " : '';

  return (
    <Screen title="Ask Claude" onBack={onClose}>
      {round && hole !== null && <Measure round={round} hole={hole} into={measure} />}
      {link.connected === false && (
        <p className="notice">Claude can't see your golf data yet. Set it up once in Settings, under Claude.</p>
      )}
      {!online && (
        <p className="notice" role="status">
          No connection. Claude needs signal, but distances, shots and scores still work.
        </p>
      )}
      {SUGGESTIONS[place].map(({ label, question }) => (
        <button
          key={label}
          className="btn huge"
          disabled={!link.connected || !online || waiting !== null}
          onClick={() => void ask(`${now}${question}${about} Use my Claude Caddie data.`)}
        >
          {label}
        </button>
      ))}
      {waiting && <p role="status">Sending your latest shots to Claude...</p>}
      {unsent && (
        <div className="notice" role="alert">
          <p>
            {link.problem ?? "Couldn't send your latest shots."} Claude may be missing your most recent shots and
            scores.
          </p>
          <button className="btn" onClick={() => openClaude(unsent)}>
            Open Claude anyway
          </button>
        </div>
      )}
      <p className="muted">Opens the Claude app with your question typed in. Change it there if you like, then send.</p>
    </Screen>
  );
}

/** Keeps GPS running while this screen shows, so that Claude gets distances from where he stands now. */
function Measure({ round, hole, into }: { round: Round; hole: number; into: { current: () => Promise<unknown> } }) {
  const gps = useGps();
  into.current = () => distancesFromHere(round, hole, gps);
  return null;
}

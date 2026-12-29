import { useGps } from '../gps/gps';
import { useDoc } from '../storage/store';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { AdviceHere, PlanACourse } from './AdviceHere';
import type { ClaudeScreenProps } from './ClaudeScreen';
import { measureFromHere } from './distances';
import { syncNow } from './link';
import { placeOf, SUGGESTIONS } from './prompt';
import { Unsent, useAsk } from './useAsk';

/** Sends the latest shots and scores, then opens the Claude app with the question typed in. */
export function OpenClaudeScreen({ roundId, hole, onClose }: ClaudeScreenProps) {
  const round = useDoc('rounds', roundId);
  const place = placeOf(roundId, hole);
  const { ask, waiting, unsent, connected, online, canAsk } = useAsk();

  const send = async () => {
    if (!round || hole === null) return syncNow();
    const distances = await measureFromHere(round, hole).catch(() => null);
    return syncNow({ roundId: round.id, hole, at: Date.now(), distances });
  };

  const about = round && place === 'finished' ? ` The round is ${round.courseName}, roundId ${round.id}.` : '';
  const now = place === 'playing' ? "I'm playing right now. " : '';

  return (
    <Screen title="Ask Claude" onBack={onClose}>
      {place === 'playing' && <KeepGpsOn />}
      {connected === false && (
        <p className="notice">Claude can't see your golf data yet. Set it up once in Settings, under Claude.</p>
      )}
      {!online && (
        <p className="notice" role="status">
          No connection. Claude needs signal, but distances, shots and scores still work.
        </p>
      )}
      <AdviceHere roundId={roundId} hole={hole} />
      {SUGGESTIONS[place].map(({ label, question }) => (
        <button
          key={label}
          className="btn item"
          disabled={!canAsk}
          onClick={() => void ask(`${now}${question}${about} Use my Claude Caddie data.`, send)}
        >
          <span className="grow">
            {label}
            <small className="muted">{question}</small>
          </span>
          <Icon name="next" />
        </button>
      ))}
      {place === 'home' && <PlanACourse />}
      {waiting && (
        <p role="status">
          {place === 'playing'
            ? 'Measuring from here and sending your shots...'
            : 'Sending your latest shots to Claude...'}
        </p>
      )}
      <Unsent question={unsent} missing="Claude may be missing your most recent shots and scores." />
      <p className="muted">Opens the Claude app with your question typed in. Change it there if you like, then send.</p>
    </Screen>
  );
}

/** Keeps GPS running while this shows, so that Claude gets distances from where he stands now. */
export function KeepGpsOn() {
  useGps();
  return null;
}

import { useEffect, useRef, useState } from 'react';
import { useList } from '../storage/store';
import { Screen } from '../ui/Screen';
import { AdviceHere } from './AdviceHere';
import { AnswerText } from './AnswerText';
import { chatLines, knownDistances, type Chat } from './chat';
import type { ClaudeScreenProps } from './ClaudeScreen';
import { removeUnknownDistances } from './distanceGuard';
import { KeepGpsOn } from './OpenClaudeScreen';
import { placeOf, SUGGESTIONS } from './prompt';
import { enter, send, showChat, stop, useSession } from './session';
import { useOnline } from './useOnline';

export function InAppChat({ roundId, hole, onClose }: ClaudeScreenProps) {
  const session = useSession();
  const online = useOnline();
  const [draft, setDraft] = useState('');
  const chats = useList<string, Chat>('chats');
  const end = useRef<HTMLDivElement>(null);
  const place = placeOf(roundId, hole);

  useEffect(() => enter(roundId), [roundId]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [session.chat, session.question, session.answer, session.problem]);

  const canAsk = online && !session.busy;
  const submit = (question: string) => {
    if (!canAsk || !question.trim()) return;
    setDraft('');
    void send(question.trim(), hole);
  };

  const messages = session.chat?.messages ?? [];
  const known = knownDistances(messages);
  const fresh = !session.chat && !session.question;
  const past = [...chats].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);

  return (
    <Screen title="Claude" onBack={onClose}>
      {place === 'playing' && <KeepGpsOn />}
      {!online && (
        <p className="notice" role="status">
          No connection. Claude needs signal, but distances, shots and scores still work.
        </p>
      )}
      {place === 'home' && !fresh && (
        <button className="btn" onClick={() => showChat(null)}>
          New chat
        </button>
      )}
      {(place === 'playing' || fresh) && <AdviceHere roundId={roundId} hole={hole} />}
      <div className="claude-talk">
        {chatLines(messages).map((line, i) =>
          line.from === 'golfer' ? (
            <p key={i} className="claude-question">
              {line.text}
            </p>
          ) : (
            <div key={i}>
              <AnswerText text={removeUnknownDistances(line.text, known)} />
            </div>
          ),
        )}
        {session.question && <p className="claude-question">{session.question}</p>}
        {session.busy && (
          <div aria-live="polite">{session.answer ? <AnswerText text={session.answer} /> : <p>Thinking...</p>}</div>
        )}
        {session.problem && (
          <div className="notice" role="alert">
            <p>{session.problem.message}</p>
            <button className="btn" disabled={!canAsk} onClick={() => submit(session.question ?? '')}>
              Try again
            </button>
          </div>
        )}
        <div ref={end} />
      </div>
      {!session.busy && (place === 'playing' || fresh) && (
        <div className="claude-suggestions">
          {SUGGESTIONS[place].map((s) => (
            <button key={s.label} className="btn" disabled={!canAsk} onClick={() => submit(s.question)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          submit(draft);
        }}
      >
        <input
          value={draft}
          placeholder="Ask Claude"
          aria-label="Ask Claude"
          onChange={(e) => setDraft(e.target.value)}
        />
        {session.busy ? (
          <button type="button" className="btn" onClick={stop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn primary" disabled={!canAsk || !draft.trim()}>
            Ask
          </button>
        )}
      </form>
      {place === 'home' && fresh && past.length > 0 && (
        <>
          <h2>Past chats</h2>
          <ul className="list">
            {past.map((chat) => (
              <li key={chat.id}>
                <button className="btn item" onClick={() => showChat(chat)}>
                  <span className="grow">
                    {chat.title}
                    <small>{new Date(chat.updatedAt).toLocaleDateString()}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Screen>
  );
}

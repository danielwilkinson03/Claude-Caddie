import { useState } from 'react';
import { store } from '../storage/store';
import type { Debrief as Answers, Round } from '../types';
import { answersOf, DEBRIEF } from './round';

/** After this long the questions wait behind a button, so opening an old round isn't a quiz. */
const ASK_FOR_MS = 24 * 60 * 60_000;
const EMPTY: Answers = { feltGood: '', costMe: '', howIWas: '' };

/** Three questions about a finished round, for Claude to read beside the numbers. All of them can be skipped. */
export function Debrief({ round }: { round: Round }) {
  const [open, setOpen] = useState(!round.debrief && Date.now() - round.finishedAt! < ASK_FOR_MS);
  const answers = answersOf(round);
  // Saved as he types, so leaving halfway loses nothing.
  const save = (change: Partial<Answers>) => {
    const latest = store.get('rounds', round.id);
    if (latest) void store.put('rounds', round.id, { ...latest, debrief: { ...EMPTY, ...latest.debrief, ...change } });
  };

  if (open)
    return (
      <section className="panel debrief" aria-label="Three quick questions">
        <h2>Three quick questions</h2>
        <p className="muted">Claude reads your answers with your scores. Skip any you like.</p>
        {DEBRIEF.map(({ key, question }) => (
          <label key={key}>
            {question}
            <textarea rows={2} maxLength={600} value={round.debrief?.[key] ?? ''} onChange={(e) => save({ [key]: e.target.value })} />
          </label>
        ))}
        <button
          className="btn"
          onClick={() => {
            save({}); // Skipping counts as an answer, so he isn't asked again.
            setOpen(false);
          }}
        >
          {answers.length ? 'Done' : 'Skip'}
        </button>
      </section>
    );
  if (!answers.length)
    return (
      <button className="btn item opens" onClick={() => setOpen(true)}>
        <span className="grow">
          Three quick questions
          <small>What felt good, and what cost you strokes</small>
        </span>
      </button>
    );
  return (
    <section className="panel" aria-label="How you said it went">
      <h2>In your words</h2>
      {answers.map(({ question, answer }) => (
        <p key={question} className="grow">
          <span className="muted">{question}</span>
          <br />
          {answer}
        </p>
      ))}
      <button className="btn" onClick={() => setOpen(true)}>
        Change your answers
      </button>
    </section>
  );
}

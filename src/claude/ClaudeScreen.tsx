import { useEffect, useRef, useState } from 'react'
import { store } from '../storage'
import { AnswerText } from './AnswerText'
import { chatLines, knownDistances, type Chat } from './chat'
import { removeUnknownDistances } from './distanceGuard'
import { readKey } from './keyVault'
import { SUGGESTIONS } from './prompt'
import { enter, send, showChat, stop, useSession } from './session'
import './claude.css'

interface Props {
  roundId: string | null
  hole: number | null
  onClose(): void
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

export function ClaudeScreen({ roundId, hole, onClose }: Props) {
  const session = useSession()
  const online = useOnline()
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [draft, setDraft] = useState('')
  const [pastChats, setPastChats] = useState<Chat[]>([])
  const end = useRef<HTMLDivElement>(null)
  const inRound = roundId !== null

  useEffect(() => {
    void enter(roundId)
    readKey().then((key) => setHasKey(key !== null), () => setHasKey(false))
  }, [roundId])

  useEffect(() => {
    if (inRound || session.chat) return
    void store.list<Chat>('chats').then((all) => setPastChats(all.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20)))
  }, [inRound, session.chat])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [session.chat, session.question, session.answer, session.problem])

  const canAsk = online && hasKey === true && !session.busy
  const submit = (question: string) => {
    if (!canAsk || !question.trim()) return
    setDraft('')
    void send(question.trim(), hole, async () => null)
  }

  const messages = session.chat?.messages ?? []
  const known = knownDistances(messages)
  const fresh = !session.chat && !session.question

  return (
    <section className="claude" aria-label="Claude">
      <header className="claude-top">
        <button onClick={onClose}>{inRound ? `Back to hole ${hole ?? ''}`.trim() : 'Back'}</button>
        <h1>Claude</h1>
        {!inRound && !fresh ? <button onClick={() => showChat(null)}>New chat</button> : <span />}
      </header>

      {!online && <p className="claude-notice" role="status">No connection. Claude needs signal, but distances, shots and scores still work.</p>}
      {hasKey === false && <p className="claude-notice" role="status">Claude isn't set up yet. Add your key in Settings.</p>}

      <div className="claude-talk">
        {chatLines(messages).map((line, i) =>
          line.from === 'golfer' ? (
            <p key={i} className="claude-question">{line.text}</p>
          ) : (
            <div key={i} className="claude-answer"><AnswerText text={removeUnknownDistances(line.text, known)} /></div>
          ),
        )}
        {session.question && <p className="claude-question">{session.question}</p>}
        {session.busy && (
          <div className="claude-answer" aria-live="polite">
            {session.answer ? <AnswerText text={session.answer} /> : <p className="claude-thinking">Thinking...</p>}
          </div>
        )}
        {session.problem && (
          <div className="claude-notice" role="alert">
            <p>{session.problem.message}</p>
            <button disabled={!canAsk} onClick={() => submit(session.question ?? '')}>Try again</button>
          </div>
        )}
        {fresh && !inRound && pastChats.length > 0 && (
          <nav className="claude-past" aria-label="Past chats">
            <h2>Past chats</h2>
            {pastChats.map((chat) => (
              <button key={chat.id} onClick={() => showChat(chat)}>
                {chat.title}
                <small>{new Date(chat.updatedAt).toLocaleDateString()}</small>
              </button>
            ))}
          </nav>
        )}
        <div ref={end} />
      </div>

      {(inRound || fresh) && !session.busy && (
        <div className="claude-suggestions">
          {SUGGESTIONS[inRound ? 'round' : 'home'].map((s) => (
            <button key={s.label} disabled={!canAsk} onClick={() => submit(s.question)}>{s.label}</button>
          ))}
        </div>
      )}

      <form className="claude-ask" onSubmit={(e) => { e.preventDefault(); submit(draft) }}>
        <textarea
          rows={1}
          value={draft}
          placeholder="Ask Claude"
          aria-label="Ask Claude"
          onChange={(e) => setDraft(e.target.value)}
        />
        {session.busy
          ? <button type="button" onClick={stop}>Stop</button>
          : <button type="submit" disabled={!canAsk || !draft.trim()}>Ask</button>}
      </form>
    </section>
  )
}

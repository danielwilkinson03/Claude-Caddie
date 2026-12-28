import { useSyncExternalStore } from 'react'
import { store } from '../storage'
import type { Club, Round } from '../types'
import { ask, ClaudeProblem, createClient, toProblem, type ProblemKind } from './api'
import { knownDistances, questionMessage, titleFor, type Chat } from './chat'
import { holdBackUnfinishedNumber, removeUnknownDistances } from './distanceGuard'
import { currentHole } from './gameData'
import { readKey } from './keyVault'
import { overLimit } from './spending'
import { readSpending, updateSpending } from './spendingStore'

// The conversation lives outside the screen, so Daniel can ask, go back to the hole to
// play or score, and find the answer waiting when he returns.

export interface SessionState {
  roundId: string | null
  chat: Chat | null
  /** The question being answered, or the one that just failed. */
  question: string | null
  /** The answer so far, already checked for distances the app didn't supply. */
  answer: string
  busy: boolean
  problem: { kind: ProblemKind; message: string } | null
}

const empty = (roundId: string | null): SessionState => ({
  roundId, chat: null, question: null, answer: '', busy: false, problem: null,
})

let state = empty(null)
let running: AbortController | null = null
const listeners = new Set<() => void>()

function set(change: Partial<SessionState>) {
  state = { ...state, ...change }
  listeners.forEach((tell) => tell())
}

export const useSession = () =>
  useSyncExternalStore((tell) => (listeners.add(tell), () => listeners.delete(tell)), () => state)

export function stop() {
  running?.abort()
}

export function showChat(chat: Chat | null) {
  stop()
  running = null
  set({ ...empty(state.roundId), chat })
}

/** Called when the screen opens. A round continues its own chat; the home screen starts fresh. */
export async function enter(roundId: string | null) {
  if (state.roundId === roundId && (state.busy || state.chat || state.question)) return
  stop()
  running = null
  const entered = empty(roundId)
  state = entered
  set({})
  if (roundId === null) return
  const chats = (await store.list<Chat>('chats')).filter((c) => c.roundId === roundId)
  const latest = chats.sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (latest && state.roundId === roundId && !state.chat && !state.question) set({ chat: latest })
}

export async function send(question: string, hole: number | null, distances: () => Promise<unknown>) {
  if (state.busy) return
  const mine = new AbortController()
  running = mine
  const { roundId, chat } = state
  set({ question, answer: '', busy: true, problem: null })
  // Opening another chat replaces `running`; a late answer must not appear in it.
  const update = (change: Partial<SessionState>) => {
    if (running === mine) set(change)
  }

  try {
    const [key, rounds, clubs, savedSpending] = await Promise.all([
      readKey(), store.list<Round>('rounds'), store.list<Club>('clubs'), readSpending(),
    ])
    if (!key) throw new ClaudeProblem('key')
    let spending = savedSpending

    const round = rounds.find((r) => r.id === roundId)
    const appData = round && hole !== null
      ? { currentHole: { ...currentHole(round, hole, clubs, rounds), distancesFromHere: await distances().catch(() => null) } }
      : null

    const messages = await ask({
      client: createClient(key),
      messages: [...(chat?.messages ?? []), questionMessage(question, appData)],
      data: { rounds, clubs },
      quick: appData !== null,
      signal: mine.signal,
      canSpend: () => !overLimit(spending),
      onSpend: (dollars) => {
        const add = (s: typeof spending) => ({ ...s, dollars: s.dollars + dollars })
        spending = add(spending)
        void updateSpending(add).catch(() => {})
      },
      onText: (text, soFar) =>
        update({ answer: removeUnknownDistances(holdBackUnfinishedNumber(text), knownDistances(soFar)) }),
    })

    const now = Date.now()
    const saved: Chat = {
      id: chat?.id ?? crypto.randomUUID(),
      title: chat?.title ?? titleFor(question),
      roundId,
      createdAt: chat?.createdAt ?? now,
      updatedAt: now,
      messages,
    }
    await store.put('chats', saved.id, saved)
    update({ chat: saved, question: null, answer: '', busy: false })
  } catch (error) {
    const problem = toProblem(error)
    update({ busy: false, answer: '', problem: { kind: problem.kind, message: problem.message } })
  }
}

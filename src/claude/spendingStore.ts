import { store } from '../storage'
import { spendingNow, type Spending } from './spending'

const load = async () => spendingNow(await store.get<Spending>('claude', 'spending'), Date.now())

let last: Promise<unknown> = Promise.resolve()

/** Changes run one after another so that a new limit and a new cost can't overwrite each other. */
export function updateSpending(change: (now: Spending) => Spending): Promise<Spending> {
  const next = last.then(async () => {
    const changed = change(await load())
    await store.put('claude', 'spending', changed)
    return changed
  })
  last = next.catch(() => {})
  return next
}

export const readSpending = (): Promise<Spending> => last.then(load)

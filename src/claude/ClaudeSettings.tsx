import { useEffect, useState } from 'react'
import { checkKey, createClient, toProblem } from './api'
import { forgetKey, keyMistake, readKey, saveKey } from './keyVault'
import type { Spending } from './spending'
import { readSpending, updateSpending } from './spendingStore'
import './claude.css'

export function ClaudeSettings() {
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [checking, setChecking] = useState(false)
  const [spending, setSpending] = useState<Spending | null>(null)
  const [limit, setLimit] = useState('')

  useEffect(() => {
    readKey().then((key) => setHasKey(key !== null), () => setHasKey(false))
    void readSpending().then((s) => {
      setSpending(s)
      setLimit(String(s.monthlyLimit))
    })
  }, [])

  const save = async () => {
    const key = draft.trim()
    const mistake = keyMistake(key)
    if (mistake) return setMessage(mistake)
    setChecking(true)
    setMessage('')
    try {
      await checkKey(createClient(key))
      await saveKey(key)
      setHasKey(true)
      setDraft('')
      setMessage('Claude is connected.')
    } catch (error) {
      const problem = toProblem(error)
      setMessage(problem.kind === 'key' ? 'Claude rejected that key. Check that you copied all of it.' : problem.message)
    } finally {
      setChecking(false)
    }
  }

  const remove = async () => {
    await forgetKey()
    setHasKey(false)
    setMessage('Key removed from this phone. To cancel it completely, delete it at platform.claude.com too.')
  }

  const saveLimit = async () => {
    const dollars = Number(limit)
    if (!limit.trim() || !Number.isFinite(dollars) || dollars < 0) return setMessage('Enter the limit as a number of dollars.')
    setSpending(await updateSpending((s) => ({ ...s, monthlyLimit: dollars })))
    setMessage('Limit saved.')
  }

  return (
    <section className="claude-settings">
      <h2>Claude</h2>
      {hasKey === true && (
        <div className="claude-row">
          <span>Connected</span>
          <button onClick={() => void remove()}>Remove key</button>
        </div>
      )}
      {hasKey === false && (
        <form onSubmit={(e) => { e.preventDefault(); void save() }}>
          <label htmlFor="claude-key">Claude API key</label>
          <input
            id="claude-key" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
            value={draft} onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" disabled={checking || !draft.trim()}>{checking ? 'Checking...' : 'Connect'}</button>
          <p>Create one at platform.claude.com, under API keys. It is kept encrypted on this phone only.</p>
        </form>
      )}
      {spending && (
        <form onSubmit={(e) => { e.preventDefault(); void saveLimit() }}>
          <p>Used this month: about ${spending.dollars.toFixed(2)} of ${spending.monthlyLimit.toFixed(2)}</p>
          <label htmlFor="claude-limit">Stop at this many dollars a month</label>
          <input id="claude-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
          <button type="submit">Save limit</button>
        </form>
      )}
      <p role="status">{message}</p>
    </section>
  )
}

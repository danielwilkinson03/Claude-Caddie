import { useEffect, useState } from 'react';
import { useDoc } from '../storage/store';
import { checkKey, createClient, toProblem } from './api';
import { forgetSecret, keyMistake, readSecret, saveSecret } from './keyVault';
import { spendingNow, type Spending } from './spending';
import { updateSpending } from './spendingStore';

/** The paid option, off until Daniel adds a key: chatting inside this app instead of in the Claude app. */
export function InAppChatSettings() {
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const spending = spendingNow(useDoc<string, Spending>('claude', 'spending'), Date.now());
  const [limit, setLimit] = useState(String(spending.monthlyLimit));

  useEffect(() => {
    readSecret('claude-api-key').then(
      (saved) => setHasKey(saved !== null),
      () => undefined,
    );
  }, []);

  const turnOn = async () => {
    const typed = key.trim();
    const mistake = keyMistake(typed);
    if (mistake) return setMessage(mistake);
    setChecking(true);
    setMessage('');
    try {
      await checkKey(createClient(typed));
      await saveSecret('claude-api-key', typed);
      setHasKey(true);
      setKey('');
      setMessage('Chat in this app is on.');
    } catch (error) {
      const problem = toProblem(error);
      setMessage(
        problem.kind === 'key' ? 'Claude rejected that key. Check that you copied all of it.' : problem.message,
      );
    } finally {
      setChecking(false);
    }
  };

  const turnOff = async () => {
    await forgetSecret('claude-api-key');
    setHasKey(false);
    setMessage('Off. To cancel the key completely, delete it at platform.claude.com too.');
  };

  const saveLimit = async () => {
    const dollars = Number(limit);
    if (!limit.trim() || !Number.isFinite(dollars) || dollars < 0)
      return setMessage('Enter the limit as a number of dollars.');
    await updateSpending((s) => ({ ...s, monthlyLimit: dollars }));
    setMessage('Limit saved.');
  };

  return (
    <details className="claude-form">
      <summary>Chat inside this app (paid): {hasKey ? 'on' : 'off'}</summary>
      {hasKey ? (
        <>
          <p>
            Used this month: about ${spending.dollars.toFixed(2)} of ${spending.monthlyLimit.toFixed(2)}
          </p>
          <label htmlFor="claude-limit">Stop at this many dollars a month</label>
          <input id="claude-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} />
          <button className="btn" onClick={() => void saveLimit()}>
            Save limit
          </button>
          <button className="btn" onClick={() => void turnOff()}>
            Turn off and remove key
          </button>
        </>
      ) : (
        <>
          <p className="muted">
            Answers appear in this app instead of the Claude app. Each question uses Claude API credit, a few cents at a
            time. It needs a key from platform.claude.com, kept encrypted on this phone.
          </p>
          <label htmlFor="claude-key">Claude API key</label>
          <input
            id="claude-key"
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <button className="btn" disabled={checking || !key.trim()} onClick={() => void turnOn()}>
            {checking ? 'Checking...' : 'Turn on'}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}

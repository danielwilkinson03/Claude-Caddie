import { useState } from 'react';
import { InAppChatSettings } from './InAppChatSettings';
import { connect, disconnect, forgetService, getCode, useLink } from './link';

const GUIDE = 'https://github.com/danielwilkinson03/Claude-Caddie/blob/main/docs/CONNECT_CLAUDE.md';

export function ClaudeSettings() {
  const link = useLink();
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [message, setMessage] = useState('');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2>Claude</h2>
      {link.connected === false && (
        <form
          className="claude-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => connect(address));
          }}
        >
          <p className="muted">
            Lets the Claude app read your rounds, shots and club distances, at no cost. Your GPS positions stay on this
            phone. <a href={GUIDE}>How to set it up</a>
          </p>
          <label htmlFor="claude-address">Address of your Claude service</label>
          <input
            id="claude-address"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            placeholder="claude-caddie.example.workers.dev"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <button className="btn primary" disabled={busy || !address.trim()}>
            {busy ? 'Connecting...' : 'Connect'}
          </button>
        </form>
      )}
      {link.connected && link.address && (
        <div className="claude-form">
          <p>
            Connected.{' '}
            {link.sending
              ? 'Sending changes...'
              : link.problem
                ? 'Some changes are waiting to be sent.'
                : 'Up to date.'}
          </p>
          {link.problem && <p className="notice">{link.problem}</p>}
          <p className="muted">
            In Claude, add a custom connector with this address, then type in a code from here.
            <br />
            <b className="claude-address">{link.address}/mcp</b>
          </p>
          {code && (
            <p role="status">
              Code: <b className="claude-code">{code}</b>
              <br />
              Works once, for 10 minutes.
            </p>
          )}
          <button className="btn" disabled={busy} onClick={() => void run(async () => setCode(await getCode()))}>
            Get a code
          </button>
          {sure ? (
            <div className="notice">
              <p>This deletes the copy Claude reads and signs Claude out. Your rounds and clubs stay on this phone.</p>
              <div className="row">
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      try {
                        await disconnect();
                      } catch (error) {
                        setStuck(true);
                        throw error;
                      }
                      setCode('');
                      setSure(false);
                      setStuck(false);
                    })
                  }
                >
                  Disconnect
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setSure(false);
                    setStuck(false);
                  }}
                >
                  Cancel
                </button>
              </div>
              {stuck && (
                <>
                  <p>
                    The copy wasn't deleted. If you already deleted the service in Cloudflare, forget it here. Otherwise
                    try again when you have signal.
                  </p>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await forgetService();
                        setCode('');
                        setSure(false);
                        setStuck(false);
                      })
                    }
                  >
                    Forget this service
                  </button>
                </>
              )}
            </div>
          ) : (
            <button className="btn quiet" onClick={() => setSure(true)}>
              Disconnect
            </button>
          )}
        </div>
      )}
      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}
      <InAppChatSettings />
    </>
  );
}

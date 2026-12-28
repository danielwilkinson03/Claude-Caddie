import { useRef, useState } from 'react';
import { ClaudeSettings } from './claude';
import { saveBackup } from './storage/backup';
import { store, type ExportFile } from './storage/store';
import { Screen } from './ui/Screen';

export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<ExportFile | null>(null);
  const failed = (error: unknown) => setMessage(error instanceof Error ? error.message : String(error));

  const read = async (file: File | undefined) => {
    if (!file) return;
    setMessage('');
    try {
      setPending(JSON.parse(await file.text()) as ExportFile);
    } catch {
      setMessage('This is not a Claude Caddie backup file.');
    }
  };

  return (
    <Screen title="Settings" onBack={onBack}>
      <section className="panel">
        <ClaudeSettings />
      </section>
      <section className="panel">
        <h2>Backup</h2>
        <p className="muted">
          A backup file holds your clubs, rounds and shots, including where you played. Keep it somewhere private, such as
          your own Google Drive.
        </p>
        <button className="btn" onClick={() => void saveBackup(store.exportAll()).catch(failed)}>
          Save a backup
        </button>
        <button className="btn" onClick={() => picker.current?.click()}>
          Restore a backup
        </button>
        <input
          ref={picker}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {pending && (
          <div className="notice">
            <p>Restoring replaces any club or round that is also in the backup. Nothing else is removed.</p>
            <div className="row">
              <button
                className="btn"
                onClick={() => {
                  store.importAll(pending).then(() => setMessage('Backup restored.'), failed);
                  setPending(null);
                }}
              >
                Restore
              </button>
              <button className="btn" onClick={() => setPending(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {message && <p role="status">{message}</p>}
      </section>
    </Screen>
  );
}

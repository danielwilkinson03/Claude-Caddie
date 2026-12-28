import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startSync } from './claude';
import { store } from './storage/store';
import { ErrorScreen } from './ui/ErrorScreen';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

store.open().then(
  () => {
    root.render(
      <StrictMode>
        <ErrorScreen>
          <App />
        </ErrorScreen>
      </StrictMode>,
    );
    void startSync();
  },
  (error: unknown) =>
    // Stop here rather than start empty: carrying on could overwrite rounds that are still on the phone.
    root.render(
      <main className="screen">
        <h1>Couldn't open your saved golf data</h1>
        <p>{error instanceof Error ? error.message : String(error)}</p>
        <p>Nothing has been deleted. Don't uninstall the app, because that would remove the data.</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Try again
        </button>
      </main>,
    ),
);

import { activeRound } from './round/round';
import { useList } from './storage/store';
import { Icon } from './ui/icons';
import { downloadOf, INSTALL_GUIDE, useUpdate } from './update';

/** Offers a newer official version. Nothing shows without one, or during a round, because installing closes the app. */
export function UpdateNotice() {
  const { update } = useUpdate();
  const playing = activeRound(useList('rounds'));
  if (!update || playing) return null;
  return (
    <a className="btn item" href={downloadOf(update)}>
      <span className="grow">
        Get version {update.name}
        <small className="muted">Open the download and tap Update. Your clubs and rounds stay.</small>
      </span>
      <Icon name="next" />
    </a>
  );
}

/** Which version this is, for Settings. */
export function AboutThisApp() {
  const { installed, update, state } = useUpdate();
  if (!installed) return null;
  return (
    <section className="panel">
      <h2>This app</h2>
      <p>
        Version {installed.name}
        {state === 'checking' && '. Looking for a newer one…'}
        {state === 'checked' && !update && '. You have the newest version.'}
        {state === 'failed' && !update && ". Couldn't check for a newer one. Try again when you have signal."}
      </p>
      <UpdateNotice />
      <p className="muted">
        Updates install over this version and keep your clubs and rounds. Uninstalling the app deletes them.{' '}
        <a href={INSTALL_GUIDE}>How to update</a>
      </p>
    </section>
  );
}

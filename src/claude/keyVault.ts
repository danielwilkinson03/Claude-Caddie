import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Capacitor } from '@capacitor/core';

/**
 * Secrets live only here: encrypted by the phone's Android Keystore, outside the saved-data store so that they are
 * never part of a backup, and never logged.
 */
type Secret = 'claude-api-key' | 'claude-link';

/** A browser (tests, screenshots) has no Keystore, so there secrets are forgotten on reload. */
const browser = new Map<Secret, string>();
const onPhone = Capacitor.isNativePlatform();

export const readSecret = async (name: Secret): Promise<string | null> =>
  onPhone ? SecureStorage.getItem(name) : (browser.get(name) ?? null);

export async function saveSecret(name: Secret, value: string): Promise<void> {
  if (onPhone) await SecureStorage.setItem(name, value);
  else browser.set(name, value);
}

export async function forgetSecret(name: Secret): Promise<void> {
  if (onPhone) await SecureStorage.removeItem(name);
  else browser.delete(name);
}

/** Explains what is wrong with a pasted API key, or returns null when it looks right. */
export function keyMistake(key: string): string | null {
  if (key.startsWith('sk-ant-admin'))
    return 'That is an admin key, which can change your whole account. Create a normal API key instead.';
  if (!key.startsWith('sk-ant-')) return 'Claude keys start with "sk-ant-". Copy the whole key and paste it again.';
  if (/\s/.test(key) || key.length < 40) return 'That key looks incomplete. Copy the whole key and paste it again.';
  return null;
}

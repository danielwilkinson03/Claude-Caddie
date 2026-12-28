import { Capacitor } from '@capacitor/core'
import { SecureStorage } from '@aparajita/capacitor-secure-storage'

// The Claude key lives only here: encrypted by the phone's Android Keystore, outside the
// saved-data store so that it is never part of an export, and never logged.

const NAME = 'claude-api-key'
/** In a desktop browser (tests, screenshots) there is no Keystore, so the key is forgotten on reload. */
let browserKey: string | null = null

export async function readKey(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return browserKey
  return SecureStorage.getItem(NAME)
}

export async function saveKey(key: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) browserKey = key
  else await SecureStorage.setItem(NAME, key)
}

export async function forgetKey(): Promise<void> {
  if (!Capacitor.isNativePlatform()) browserKey = null
  else await SecureStorage.removeItem(NAME)
}

/** Explains what is wrong with a pasted key, or returns null when it looks right. */
export function keyMistake(key: string): string | null {
  if (key.startsWith('sk-ant-admin')) return 'That is an admin key, which can change your whole account. Create a normal API key instead.'
  if (!key.startsWith('sk-ant-')) return 'Claude keys start with "sk-ant-". Copy the whole key and paste it again.'
  if (/\s/.test(key) || key.length < 40) return 'That key looks incomplete. Copy the whole key and paste it again.'
  return null
}

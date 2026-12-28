import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ExportFile } from './store';

/** Hands the backup to Android's share panel, or downloads it in a browser. */
export async function saveBackup(file: ExportFile): Promise<void> {
  const name = `claude-caddie-backup-${new Date(file.exportedAt).toISOString().slice(0, 10)}.json`;
  const text = JSON.stringify(file);
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({
      path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8,
    });
    // Closing the share panel without choosing is reported as an error, but nothing went wrong.
    await Share.share({ title: name, files: [uri] }).catch((error: unknown) => {
      if (!/cancel/i.test(String((error as Error)?.message))) throw error;
    });
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

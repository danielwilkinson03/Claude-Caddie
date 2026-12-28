import { Capacitor } from '@capacitor/core';

/** Opens a new chat in the Claude app with the question typed in, ready to send. */
export function openClaude(question: string): void {
  const url = `https://claude.ai/new?q=${encodeURIComponent(question)}`;
  // Android hands claude.ai links to the Claude app when it is installed, and to the browser when it isn't.
  if (Capacitor.isNativePlatform()) window.location.href = url;
  else window.open(url, '_blank', 'noopener');
}

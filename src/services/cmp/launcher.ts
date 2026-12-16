import { sendTo, type Failure } from './bridge';

/** Set on AeroGap's pages by the extension's announce.js. */
export function hasExtension(): boolean {
  return Boolean(document.documentElement.dataset.aerogapExtension);
}

/**
 * Opens the shop's software. With the browser extension, the AeroGap side
 * window opens beside it; otherwise it is an ordinary new tab.
 */
export async function openShopApp(app: { url: string; beside: boolean }): Promise<void> {
  if (app.beside && hasExtension()) {
    const reply = await sendTo<{ ok: true } | Failure>(
      document.documentElement.dataset.aerogapExtension ?? null,
      { type: 'open', url: app.url }
    );
    if (reply.ok) return;
  }
  window.open(app.url, '_blank', 'noopener,noreferrer');
}

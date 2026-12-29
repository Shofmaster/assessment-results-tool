import { sendTo, type Failure } from './bridge';

/** Set on AeroGap's pages by the extension's announce.js. */
const extension = () => document.documentElement.dataset.aerogapExtension ?? null;

/**
 * Opens the shop's software. With the browser extension, the AeroGap side
 * window opens beside it; otherwise it is an ordinary new tab.
 */
export async function openShopApp(app: { url: string; beside: boolean }): Promise<void> {
  if (app.beside && extension()) {
    const reply = await sendTo<{ ok: true } | Failure>(extension(), {
      type: 'open',
      url: app.url,
    });
    if (reply.ok) return;
  }
  window.open(app.url, '_blank', 'noopener,noreferrer');
}

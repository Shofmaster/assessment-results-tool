/**
 * The newest extension people can get. Raise it only after the Chrome Web Store
 * has approved that version, or AeroGap asks for an update nobody can install.
 */
export const LATEST_EXTENSION = '0.8.0';

/** Its Chrome Web Store page. Empty until it is published, which hides the install steps. */
export const EXTENSION_STORE_URL: string = '';

/** What the extension's announce.js wrote on this page. Before 0.8.0 it gave no version. */
export function installedExtension(): { version: string | null; fromStore: boolean } | null {
  const page = document.documentElement.dataset;
  if (!page.aerogapExtension) return null;
  return {
    version: page.aerogapExtensionVersion ?? null,
    fromStore: page.aerogapExtensionFromStore === 'yes',
  };
}

export function isOlder(version: string | null, than: string): boolean {
  if (!version) return true;
  const a = version.split('.').map(Number);
  const b = than.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const gap = (a[i] ?? 0) - (b[i] ?? 0);
    if (gap !== 0) return gap < 0;
  }
  return false;
}

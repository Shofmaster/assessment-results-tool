/**
 * The address of a shop's software, cleaned up, or null when it cannot be used.
 * Only web pages are allowed: a "javascript:" address would run inside AeroGap,
 * and one carrying a user name or password would store it for the whole shop.
 */
export function cleanShopAppUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > 2000 || /\s/.test(text)) return null;
  // "host:8080" is an address without a scheme, not a scheme called "host".
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text);
  let url: URL;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!url.hostname || url.username || url.password) return null;
  return url.href;
}

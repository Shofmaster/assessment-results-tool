const FALLBACK = 'Something went wrong';

const FUNCTION_INVOCATION_FAILED_HINT =
  'Backend call failed. Run `npm run setup` or see FIX_SERVER_ERROR_STEPS.md for step-by-step instructions. Check Convex Dashboard → Logs for the request ID.';

/** What the server itself said: the thrown text, without Convex's prefix and stack. */
function serverText(message: string): string | null {
  const failure = /^\[CONVEX [^\]]*\]\s*(?:\[Request ID: ([^\]]+)\]\s*)?(?:Server Error)?([\s\S]*)$/.exec(message);
  if (!failure) return null;
  const said = failure[2]
    .split(/\n\s+at |\n?\s*Called by client/)[0]
    .trim()
    .replace(/^Uncaught (?:Convex)?Error:\s*/, '')
    .replace(/^Uncaught\s+/, '');
  if (said) return said;
  // Live, Convex hides anything the app did not mean for people to read.
  return `${FALLBACK}. Try again.${failure[1] ? ` If it keeps happening, report code ${failure[1]}.` : ''}`;
}

/**
 * Returns a user-facing error message from a caught Convex or other error.
 * Use in catch blocks when displaying Convex mutation/query failures to users.
 */
export function getConvexErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return FALLBACK;
  const data = (error as { data?: unknown }).data;
  const told = typeof data === 'string' ? data : (data as { message?: unknown } | undefined)?.message;
  if (typeof told === 'string' && told.trim()) return told.trim();
  if (data !== undefined) return FALLBACK;
  const message = error.message?.trim() || '';
  if (message.includes('FUNCTION_INVOCATION_FAILED')) return FUNCTION_INVOCATION_FAILED_HINT;
  return serverText(message) ?? (message || FALLBACK);
}

interface Calls {
  mutation: (...args: never[]) => Promise<unknown>;
  action: (...args: never[]) => Promise<unknown>;
}

/**
 * Makes every failed save or action carry the plain message, so a screen that
 * shows `error.message` shows what the server said and not Convex's wrapping.
 */
export function withPlainErrors<Client extends Calls>(client: Client): Client {
  for (const call of ['mutation', 'action'] as const) {
    const original = client[call].bind(client) as (...args: unknown[]) => Promise<unknown>;
    client[call] = ((...args: unknown[]) =>
      original(...args).catch((error: unknown) => {
        if (error instanceof Error) error.message = getConvexErrorMessage(error);
        throw error;
      })) as Client[typeof call];
  }
  return client;
}

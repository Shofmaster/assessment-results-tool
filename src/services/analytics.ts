import posthog from 'posthog-js';
import { getConfigValue } from '../config/runtimeEnv';
import { extensionId } from './cmp/bridge';

let enabled = false;

/**
 * Initialize PostHog product analytics. No-ops when no key is configured, so
 * local dev and key-less deployments run untouched (fail-soft).
 *
 * Self-hosted installs leave this unset so no usage data leaves the customer's
 * network. Resolving through runtimeEnv makes that an install-time choice rather
 * than something baked into the bundle.
 *
 * Session replay is sampled client-side (~20% of sessions) to control cost;
 * autocapture + custom events still fire for everyone.
 *
 * The side window shows what the extension read from the shop's maintenance software,
 * which the privacy policy and the store listing say never goes to analytics.
 */
export function initAnalytics(): void {
  const key = getConfigValue('posthogKey');
  const host = getConfigValue('posthogHost') || 'https://us.i.posthog.com';
  if (!key) return;

  const besideMaintenanceSoftware = extensionId() !== null;
  posthog.init(key, {
    api_host: host,
    capture_pageview: true,
    autocapture: !besideMaintenanceSoftware,
    // Record roughly one in five sessions to keep replay volume (and cost) down.
    disable_session_recording: besideMaintenanceSoftware || Math.random() >= 0.2,
  });
  enabled = true;
}

/** Associate subsequent events with the signed-in user. */
export function identifyUser(user: {
  id: string;
  email?: string;
  companyId?: string;
}): void {
  if (!enabled) return;
  posthog.identify(user.id, {
    email: user.email,
    companyId: user.companyId,
  });
}

/** Clear identity on sign-out so events aren't cross-attributed. */
export function resetAnalytics(): void {
  if (!enabled) return;
  posthog.reset();
}

/** Capture a product event. Safe to call even when analytics is disabled. */
export function trackEvent(
  event: string,
  props?: Record<string, unknown>,
): void {
  if (!enabled) return;
  posthog.capture(event, props);
}

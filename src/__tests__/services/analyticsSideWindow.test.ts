import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const init = vi.hoisted(() => vi.fn());
vi.mock('posthog-js', () => ({ default: { init } }));
vi.mock('../../config/runtimeEnv', () => ({ getConfigValue: () => 'key' }));

import { initAnalytics } from '../../services/analytics';

describe('analytics beside the maintenance software', () => {
  beforeEach(() => {
    init.mockClear();
    vi.spyOn(Math, 'random').mockReturnValue(0); // A session that would be recorded.
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('never records the side window, even after signing in drops the id from the address', () => {
    window.history.replaceState(null, '', `/side-window?ext=${'a'.repeat(32)}`);
    initAnalytics();
    window.history.replaceState(null, '', '/side-window');
    initAnalytics();
    for (const [, options] of init.mock.calls)
      expect(options).toMatchObject({ autocapture: false, disable_session_recording: true });
    expect(init).toHaveBeenCalledTimes(2);
  });

  it('leaves the rest of AeroGap as it was', () => {
    initAnalytics();
    expect(init.mock.calls[0][1]).toMatchObject({
      autocapture: true,
      disable_session_recording: false,
    });
  });
});

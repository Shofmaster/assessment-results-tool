import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openShopApp } from '../../services/cmp/launcher';

const APP = 'https://www.aerogaptechnologies.com';
const CMP = 'https://cmp.example.com/';

type Handler = (message: unknown, sender: unknown, reply: (r: unknown) => void) => void;

/** Enough of chrome for background.js: tabs and windows that can be opened and closed. */
async function loadExtension() {
  const tabs = new Map([[1, { id: 1, windowId: 10, url: APP, active: true }]]);
  const store: Record<string, unknown> = {};
  const focused = { window: 10 };
  const idle = { state: 'active' };
  let next = 100;
  let onMessage: Handler = () => {};
  const listen = { addListener: vi.fn() };
  const tab = (id: number) => {
    const found = tabs.get(id);
    if (!found) throw new Error('No tab');
    return found;
  };
  const area = {
    get: async (key: string) => ({ [key]: store[key] }),
    set: async (patch: object) => void Object.assign(store, patch),
    remove: async (key: string) => void delete store[key],
  };
  const windowsCreate = vi.fn(async () => ({ id: 20, tabs: [{ id: 2 }] }));
  vi.stubGlobal('chrome', {
    action: { onClicked: listen },
    idle: { queryState: async () => idle.state },
    runtime: { id: 'ext', onMessageExternal: { addListener: (h: Handler) => (onMessage = h) } },
    scripting: { executeScript: vi.fn().mockRejectedValue(new Error('no access')) },
    storage: { local: area, session: area },
    tabs: {
      get: async (id: number) => tab(id),
      create: vi.fn(async ({ url, windowId }: { url: string; windowId: number }) => {
        const made = { id: (next += 1), windowId, url, active: true };
        tabs.set(made.id, made);
        return made;
      }),
      // Like Chrome: no id means the tab in front.
      update: vi.fn(async (id: number | undefined) => tab(id ?? 1)),
    },
    windows: {
      get: async (id: number) => ({
        id, left: 0, top: 0, width: 1600, height: 900, state: 'normal', focused: focused.window === id,
      }),
      create: windowsCreate,
      update: vi.fn(async () => ({})),
      onBoundsChanged: listen,
      onRemoved: listen,
    },
  });
  vi.resetModules();
  // @ts-expect-error plain JavaScript shipped to the browser as is
  await import('../../../extension/background.js');
  const ask = (message: unknown, sender: object) =>
    new Promise<Record<string, unknown>>((resolve) =>
      onMessage(message, sender, (r) => resolve(r as Record<string, unknown>))
    );
  return { ask, tabs, focused, idle, windowsCreate };
}

const home = { tab: { id: 1, windowId: 10 }, frameId: 0, origin: APP };
const side = { tab: { id: 2, windowId: 20 }, frameId: 0, origin: APP };

afterEach(() => vi.unstubAllGlobals());

describe('opening software from the home screen', () => {
  it('opens a new tab with the side window, then goes back to the same tab', async () => {
    const { ask, tabs, windowsCreate } = await loadExtension();
    expect(await ask({ type: 'open', url: CMP }, home)).toEqual({ ok: true });
    expect([...tabs.values()].map((t) => t.url)).toEqual([APP, CMP]);
    expect(windowsCreate).toHaveBeenCalledTimes(1);
    await ask({ type: 'open', url: CMP }, home);
    expect(tabs.size).toBe(2);
    tabs.delete(101);
    await ask({ type: 'open', url: CMP }, home);
    expect([...tabs.values()].map((t) => t.url)).toEqual([APP, CMP]);
  });

  it.each([
    ['another site', { ...home, origin: 'https://evil.example' }, CMP],
    ['a frame', { ...home, frameId: 3 }, CMP],
    ['a script address', home, 'javascript:alert(1)'],
  ])('refuses %s', async (_name, sender, url) => {
    const { ask, tabs } = await loadExtension();
    expect((await ask({ type: 'open', url }, sender)).ok).toBe(false);
    expect(tabs.size).toBe(1);
  });

  it('gains no access to the page by opening it', async () => {
    const { ask } = await loadExtension();
    await ask({ type: 'open', url: CMP }, home);
    expect(await ask({ type: 'read' }, side)).toEqual({ ok: false, error: 'no-access' });
    expect(await ask({ type: 'read' }, home)).toEqual({ ok: false, error: 'refused' });
  });

  it('counts as working only with the page in front and someone at the computer', async () => {
    const { ask, tabs, focused, idle } = await loadExtension();
    await ask({ type: 'open', url: CMP }, home);
    const working = async () => (await ask({ type: 'activity' }, side)).working;
    expect(await working()).toBe(true);
    idle.state = 'idle';
    expect(await working()).toBe(false);
    idle.state = 'active';
    focused.window = 99;
    expect(await working()).toBe(false);
    focused.window = 10;
    tabs.delete(101);
    expect(await working()).toBe(false);
  });
});

describe('the home screen tile', () => {
  let open: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    open = vi.fn();
    vi.stubGlobal('open', open);
  });
  afterEach(() => delete document.documentElement.dataset.aerogapExtension);

  const install = (reply: unknown) => {
    document.documentElement.dataset.aerogapExtension = 'ext';
    const sendMessage = vi.fn((_id, _message, done) => done(reply));
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    return sendMessage;
  };

  it('uses the extension only for software marked to open beside AeroGap', async () => {
    const sendMessage = install({ ok: true });
    await openShopApp({ url: CMP, beside: true });
    expect(sendMessage).toHaveBeenCalledWith('ext', { type: 'open', url: CMP }, expect.any(Function));
    expect(open).not.toHaveBeenCalled();
    await openShopApp({ url: CMP, beside: false });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens an ordinary tab when the extension is missing or fails', async () => {
    await openShopApp({ url: CMP, beside: true });
    install({ ok: false, error: 'failed' });
    await openShopApp({ url: CMP, beside: true });
    expect(open.mock.calls).toEqual([
      [CMP, '_blank', 'noopener,noreferrer'],
      [CMP, '_blank', 'noopener,noreferrer'],
    ]);
  });
});

import { appOrigin } from './config.js';
import { aircraftTimes, lookUp, pageTabs } from './look.js';
import { aircraftOnPage, fillFields, findRows, readPage, syncExtFields } from './page.js';

const MIN_WIDTH = 380;

/** { cmpTabId, windowId, appTabId, shrunk } for the side window now open. */
async function session() {
  return (await chrome.storage.session.get('side')).side ?? {};
}
async function remember(patch) {
  await chrome.storage.session.set({ side: { ...(await session()), ...patch } });
}

chrome.action.onClicked.addListener(async (tab) => {
  // Clicking the button is what lets us read this tab, and only this tab.
  // AeroGap's own tab is not a maintenance page, so it never takes the place of one.
  const url = tab.url ?? '';
  if (/^https?:/.test(url) && new URL(url).origin !== (await appOrigin()))
    await remember({ cmpTabId: tab.id });
  await showSideWindow(tab.windowId);
});

async function showSideWindow(cmpWindowId) {
  const { windowId } = await session();
  if (windowId !== undefined) {
    try {
      await chrome.windows.update(windowId, { focused: true });
      return;
    } catch {
      // It was closed; open a new one.
    }
  }
  await openSideWindow(cmpWindowId);
}

/**
 * A tile on AeroGap's home screen: open that software with the side window
 * beside it. This grants no access to the page; only the toolbar button does.
 */
async function launch(url, windowId) {
  const { launched = {} } = await chrome.storage.session.get('launched');
  let tab;
  // Already open: go back to it, so the record on screen is not lost.
  // Without an id, tabs.update would act on whatever tab is in front.
  if (launched[url] !== undefined) {
    try {
      tab = await chrome.tabs.update(launched[url], { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      tab = undefined;
    }
  }
  tab ??= await chrome.tabs.create({ url, windowId });
  await chrome.storage.session.set({ launched: { ...launched, [url]: tab.id } });
  await remember({ cmpTabId: tab.id });
  await showSideWindow(tab.windowId);
}

/** Whether someone is at the computer with the maintenance page in front of them. */
async function working(cmpTabId) {
  if ((await chrome.idle.queryState(60)) !== 'active') return false;
  try {
    const tab = await chrome.tabs.get(cmpTabId);
    return tab.active && (await chrome.windows.get(tab.windowId)).focused;
  } catch {
    return false;
  }
}

async function openSideWindow(cmpWindowId) {
  const url = `${await appOrigin()}/side-window?ext=${chrome.runtime.id}`;
  const { bounds } = await chrome.storage.local.get('bounds');
  const cmp = await chrome.windows.get(cmpWindowId);
  const width = Math.max(MIN_WIDTH, Math.round(cmp.width / 4));
  const beside = { width, height: cmp.height, left: cmp.left + cmp.width - width, top: cmp.top };

  // Where it was last put, else beside the page, else wherever the browser allows:
  // a position is refused when it falls off the screen.
  let opened;
  let place;
  for (place of [bounds, beside, {}]) {
    if (!place) continue;
    try {
      opened = await chrome.windows.create({ url, type: 'popup', ...place });
      break;
    } catch (err) {
      if (place !== bounds && place !== beside) throw err;
    }
  }

  let shrunk;
  // Make room, so the side window does not sit on top of the page.
  if (place === beside && cmp.width - width >= 600) {
    if (cmp.state !== 'normal') await chrome.windows.update(cmpWindowId, { state: 'normal' });
    await chrome.windows.update(cmpWindowId, {
      left: cmp.left,
      top: cmp.top,
      width: cmp.width - width,
      height: cmp.height,
    });
    shrunk = { id: cmpWindowId, state: cmp.state, width: cmp.width, to: cmp.width - width };
    await chrome.windows.update(opened.id, { focused: true });
  }
  await remember({ windowId: opened.id, appTabId: opened.tabs[0].id, shrunk });
}

chrome.windows.onBoundsChanged.addListener(async (win) => {
  if (win.id !== (await session()).windowId || win.state !== 'normal') return;
  const { left, top, width, height } = win;
  await chrome.storage.local.set({ bounds: { left, top, width, height } });
});

chrome.windows.onRemoved.addListener(async (id) => {
  const { windowId, shrunk } = await session();
  if (id !== windowId) return;
  await chrome.storage.session.remove('side');
  if (!shrunk) return;
  try {
    const win = await chrome.windows.get(shrunk.id);
    // Give the space back unless the person has resized it since.
    if (win.state !== 'normal' || Math.abs(win.width - shrunk.to) > 20) return;
    await chrome.windows.update(
      shrunk.id,
      shrunk.state === 'maximized' ? { state: 'maximized' } : { width: shrunk.width }
    );
  } catch {
    // That window was closed too.
  }
});

chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  handle(message, sender).then(reply, (err) =>
    reply({ ok: false, error: 'failed', detail: String(err?.message ?? err) })
  );
  return true;
});

const plain = (tail) => tail.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The open record's aircraft when the page labels exactly one, plus known tails showing. */
async function findAircraft(inPage, tails) {
  const frames = (await inPage(aircraftOnPage, [tails])).map((f) => f.result).filter(Boolean);
  const labelled = frames.flatMap((f) => f.labelled);
  const open = new Set(labelled.map((a) => plain(a.tail))).size === 1 ? labelled[0] : null;
  if (open) open.serial = labelled.find((a) => a.serial)?.serial ?? '';
  return { open, seen: new Set(frames.flatMap((f) => f.seen)) };
}

async function readTimes(inPage) {
  const times = (await inPage(aircraftTimes, [])).flatMap((f) => f.result ?? []);
  return [...new Set(times)].slice(0, 8);
}

/**
 * Search the maintenance software or open a task to view it, read the rows that
 * match, then put the person back on the tab they were on.
 */
async function look({ kind, term }, inPage, cmpTabId) {
  const wanted = String(term ?? '').trim();
  if (!['search', 'open'].includes(kind) || wanted.length < 2 || wanted.length > 60)
    return { ok: false, error: 'not-found' };

  const could = await inPage(lookUp, [kind, wanted, false]);
  if (could.some((f) => f.result === 'editing')) return { ok: false, error: 'editing' };
  const frame = could.find((f) => f.result === 'ready');
  if (!frame) return { ok: false, error: 'not-found' };

  const read = async () => {
    const lists = (await inPage(findRows, [wanted, '', true])).map((f) => f.result).filter(Boolean);
    return {
      rows: lists.flatMap((l) => l.rows).slice(0, 40),
      total: lists.reduce((n, l) => n + l.total, 0),
      redrawn: lists.some((l) => l.fresh > 0),
    };
  };
  const first = await read();
  const before = JSON.stringify(first.rows);
  await inPage(pageTabs, [false], 0);
  await inPage(lookUp, [kind, wanted, true], frame.frameId);

  // These pages load in pieces and do not say when they are done, so wait for the
  // list to answer and then hold still. A search for rows already showing answers by
  // drawing them again or by taking the other rows away, with no change in what is read.
  // A page that shows no answer at all is given 12 tries before its rows are believed.
  let rows = [];
  let last;
  let lastTotal;
  let still = 0;
  let changed = false;
  for (let i = 0; i < 20 && still < 3; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    let found;
    try {
      found = await read();
    } catch {
      continue; // The page is between two documents.
    }
    rows = found.rows;
    const now = JSON.stringify(rows);
    changed ||= now !== before || found.total !== first.total || found.redrawn;
    const answered = changed && rows.length > 0 && found.total === lastTotal;
    still = now === last && (answered || i >= 12) ? still + 1 : 0;
    last = now;
    lastTotal = found.total;
  }
  const page = {
    title: (await chrome.tabs.get(cmpTabId)).title ?? '',
    aircraft: (await findAircraft(inPage, [])).open,
    times: await readTimes(inPage),
    rows,
    changed,
  };
  if (kind === 'open') await inPage(pageTabs, [true], 0);
  return { ok: true, page };
}

async function handle(message, sender) {
  if (message?.type === 'open') {
    // Any AeroGap page may open the shop's software; it learns nothing back.
    if (!sender.tab || sender.frameId !== 0 || sender.origin !== (await appOrigin()))
      return { ok: false, error: 'refused' };
    if (!/^https?:\/\//.test(message.url)) return { ok: false, error: 'unknown' };
    await launch(message.url, sender.tab.windowId);
    return { ok: true };
  }

  const { appTabId, cmpTabId } = await session();
  // Only the window this extension opened, still showing AeroGap, may ask.
  if (sender.tab?.id !== appTabId || sender.origin !== (await appOrigin()))
    return { ok: false, error: 'refused' };
  if (cmpTabId === undefined) return { ok: false, error: 'no-page' };
  if (message?.type === 'activity') return { ok: true, working: await working(cmpTabId) };

  const inPage = (func, args, frameId, world = 'ISOLATED') =>
    chrome.scripting.executeScript({
      target:
        frameId === undefined
          ? { tabId: cmpTabId, allFrames: true }
          : { tabId: cmpTabId, frameIds: [frameId] },
      func,
      args,
      world,
    });
  try {
    await inPage(() => true, [], 0);
  } catch {
    // Access ends when the tab moves to another site, until the button is clicked again.
    return { ok: false, error: 'no-access' };
  }

  if (message?.type === 'read') {
    // Older versions of the site do not say, and expect to be able to fill.
    const snapshotId = message.forFilling !== false ? crypto.randomUUID() : '';
    const frames = (await inPage(readPage, [snapshotId])).filter((f) => f.result);
    const tab = await chrome.tabs.get(cmpTabId);
    // Lists are read only to answer a question, and only the rows that bear on it.
    const question = String(message.question ?? '').slice(0, 2000);
    const lists = question
      ? (await inPage(findRows, [question, String(message.earlier ?? '').slice(0, 2000)]))
          .map((f) => f.result)
          .filter(Boolean)
      : [];
    return {
      ok: true,
      page: {
        snapshotId,
        title: tab.title ?? '',
        host: tab.url ? new URL(tab.url).host : '',
        aircraft: (await findAircraft(inPage, [])).open,
        selection: frames
          .map((f) => f.result.selection)
          .filter(Boolean)
          .join('\n\n'),
        fields: frames
          .flatMap((f) =>
            f.result.fields.map((field) => ({ ...field, ref: `${f.frameId}:${field.ref}` }))
          )
          .slice(0, 80),
        details: frames.flatMap((f) => f.result.details).slice(0, 80),
        times: question ? await readTimes(inPage) : [],
        rows: lists.flatMap((l) => l.rows).slice(0, 60),
        rowsTotal: lists.reduce((n, l) => n + l.total, 0),
      },
    };
  }

  if (message?.type === 'look') return look(message, inPage, cmpTabId);

  // The due list and times on the page as it stands, to bring AeroGap's records up to date.
  if (message?.type === 'records') {
    const { open, seen } = await findAircraft(inPage, message.tails ?? []);
    const lists = await inPage(findRows, ['', '', false, true]);
    const tab = await chrome.tabs.get(cmpTabId);
    return {
      ok: true,
      host: tab.url ? new URL(tab.url).host : '',
      // Without a label, a page showing just one known tail can only be about that one.
      tail: open?.tail ?? (seen.size === 1 ? [...seen][0] : ''),
      times: await readTimes(inPage),
      rows: lists.flatMap((f) => f.result ?? []).slice(0, 1000),
    };
  }

  if (message?.type === 'fill') {
    const { snapshotId, tail, otherTails, confirmedOtherTails, items } = message;
    const { open, seen } = await findAircraft(inPage, [tail, ...otherTails]);
    if (open) {
      if (plain(open.tail) !== plain(tail)) return { ok: false, error: 'tail-missing' };
    } else {
      // Nothing says whose record this is, so a page showing several is the person's call.
      if (!seen.has(tail)) return { ok: false, error: 'tail-missing' };
      const others = otherTails.filter((t) => seen.has(t));
      if (others.length && !confirmedOtherTails)
        return { ok: false, error: 'other-tails', tails: others };
    }

    const byFrame = new Map();
    for (const item of items) {
      const [frame, ref] = item.ref.split(':');
      const list = byFrame.get(Number(frame)) ?? [];
      list.push({ ref, value: item.value, expect: item.expect });
      byFrame.set(Number(frame), list);
    }
    const results = [];
    for (const [frameId, list] of byFrame) {
      const [frame] = await inPage(fillFields, [snapshotId, list], frameId);
      const filled = frame.result ?? [];
      const ids = filled.filter((r) => r.ok && r.id).map((r) => r.id);
      const [synced] = await inPage(syncExtFields, [ids], frameId, 'MAIN');
      const stale = new Set(synced.result ?? ids);
      results.push(
        ...filled.map(({ ref, ok, reason, id }) => ({
          ref: `${frameId}:${ref}`,
          ...(ok && stale.has(id)
            ? { ok: false, reason: 'The page may not save this. Retype it by hand.' }
            : { ok, reason }),
        }))
      );
    }
    return { ok: true, results };
  }
  return { ok: false, error: 'unknown' };
}

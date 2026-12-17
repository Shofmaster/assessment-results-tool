/**
 * Looking things up in the maintenance software, the way a person would: type in
 * its search box and press Go, or click a task number to view it.
 *
 * Like page.js, Chrome copies each function across on its own, so none may use
 * anything defined outside itself.
 *
 * These are the only clicks AeroGap makes. `lookUp` presses a search box's own Go or
 * Search button, Enter in a search box that has neither, or a link whose whole text is
 * the number asked for, and nothing else, so it cannot save, sign, close or open a menu.
 * `pageTabs` goes back to a tab of the
 * software that was already open.
 */

/** Type and press Go, or open a number. With `press` false, only says whether it could. */
export function lookUp(kind, term, press) {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const visible = (el) =>
    (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true })) &&
    el.getBoundingClientRect().right + window.scrollX >= 0;

  // Someone is part way through an entry. Moving the page could lose it.
  const editing = [...document.querySelectorAll('textarea, [contenteditable]')].some(
    (el) =>
      visible(el) &&
      (el.tagName === 'TEXTAREA' ? !el.disabled && !el.readOnly : el.isContentEditable)
  );
  if (editing) return 'editing';

  if (kind === 'open') {
    if (!/\d/.test(term) || !/^[a-z0-9][a-z0-9./-]{2,29}$/i.test(term)) return '';
    const wanted = term.toUpperCase();
    const isNumber = (el) => {
      const text = clean(el.textContent).toUpperCase();
      // MyCMP adds a mark after some numbers: "282653 (P)", "05-20-00/10U".
      return (
        text.startsWith(wanted) && /^( ?\([A-Z0-9]{1,8}\))*[A-Z]?$/.test(text.slice(wanted.length))
      );
    };
    for (const cell of document.querySelectorAll('td, [role=gridcell]')) {
      if (cell.querySelector('td') || !isNumber(cell) || !visible(cell)) continue;
      const link = [...cell.querySelectorAll('*')].find((el) => {
        if (!isNumber(el) || el.closest('button, [role=button], label')) return false;
        if (el.tagName !== 'A') return getComputedStyle(el).cursor === 'pointer';
        // A link that leaves for another site or downloads a file is not a record.
        const href = el.getAttribute('href') || '#';
        return (
          !el.hasAttribute('download') &&
          (/^(#|javascript:)/i.test(href) ||
            new URL(href, location.href).origin === location.origin)
        );
      });
      if (!link) continue;
      if (press) link.click();
      return 'ready';
    }
    return '';
  }

  for (const box of document.querySelectorAll('input')) {
    if (!['text', 'search'].includes(box.type) || box.disabled || box.readOnly || !visible(box))
      continue;
    const labels = [...(box.labels ?? [])].map((l) => l.textContent).join(' ');
    const hint = `${box.placeholder} ${box.getAttribute('aria-label') || ''} ${box.title} ${labels}`;
    if (box.type !== 'search' && !/\bsearch\b/i.test(hint)) continue;
    if (/article|help/i.test(hint)) continue;
    const button = (name, levels) => {
      for (let i = 0, near = box.parentElement; i < levels && near; i += 1) {
        const hit = [
          ...near.querySelectorAll(
            'a, button, input[type=button], input[type=submit], [role=button]'
          ),
        ].find(
          (el) =>
            visible(el) &&
            !el.disabled &&
            name.test(
              clean(el.textContent || el.value || el.getAttribute('aria-label') || el.title)
            )
        );
        if (hit) return hit;
        near = near.parentElement;
      }
      return undefined;
    };
    // "Search" can also name a menu elsewhere on the page, so it has to be close by.
    const go = button(/^go$/i, 12) ?? button(/^search$/i, 4);
    // Enter in a form with anything else in it could send the whole form.
    const alone =
      !box.form ||
      ![...box.form.elements].some(
        (el) => el !== box && !['hidden', 'button', 'fieldset'].includes(el.type)
      );
    if (!go && !alone) continue;
    if (press) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, term);
      for (const type of ['input', 'change', 'keyup'])
        box.dispatchEvent(new Event(type, { bubbles: true }));
      if (go) go.click();
      else {
        const enter = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 };
        const ignored = ['keydown', 'keypress', 'keyup'].map((type) =>
          box.dispatchEvent(new KeyboardEvent(type, { ...enter, bubbles: true, cancelable: true }))
        );
        // A plain search form is sent by the browser itself, which only does so for a real key.
        if (box.form?.method === 'get' && ignored.every(Boolean)) box.form.requestSubmit();
      }
    }
    return 'ready';
  }
  return '';
}

/** Remember which of the software's own tabs is in front, then later go back to it. */
export function pageTabs(goBack) {
  const front = () =>
    [
      ...document.querySelectorAll(
        '.x-tab-strip-active, .x-tab-active, [role=tab][aria-selected=true]'
      ),
    ].filter((el) => !el.checkVisibility || el.checkVisibility({ visibilityProperty: true }));
  if (!goBack) {
    window.__aerogapTabs = front();
    return;
  }
  const now = front();
  for (const tab of window.__aerogapTabs ?? []) {
    if (now.includes(tab) || !tab.isConnected) continue;
    const target = tab.querySelector('.x-tab-strip-text') ?? tab;
    for (const type of ['mousedown', 'mouseup', 'click'])
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
  }
}

/** The aircraft's current times as the page shows them, such as "Total Time: 4522.2 HRS". */
export function aircraftTimes() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const LABEL =
    /^(total time|airframe (time|hours)|hobbs( meter)?|total (landings|cycles)|landings|cycles|log date)\s*:?$/i;
  const times = new Map();
  for (const el of document.querySelectorAll('td, th, label, span, div, b, dt')) {
    if (el.children.length > 1) continue;
    const label = clean(el.textContent);
    if (label.length > 30 || !LABEL.test(label)) continue;
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) continue;
    const value = clean(
      (el.nextElementSibling ?? el.parentElement?.nextElementSibling)?.textContent
    );
    if (!/\d/.test(value) || value.length > 30) continue;
    const name = label.replace(/\s*:$/, '');
    times.set(name, new Set([...(times.get(name) ?? []), value]));
  }
  // Two different totals means two aircraft, and nothing says which is which.
  return [...times].filter(([, v]) => v.size === 1).map(([name, v]) => `${name}: ${[...v][0]}`);
}

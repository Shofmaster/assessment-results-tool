/**
 * Functions run inside the maintenance software's page. Chrome copies each one
 * across on its own, so none may use anything defined outside itself.
 *
 * They read and they fill. Nothing here clicks, submits or presses a key, so
 * saving and signing can only be done by the person at the keyboard. Looking
 * something up takes a click; that is in look.js.
 */

/**
 * The fields that may be filled, the short form values that may only be read
 * (`details`: status, record number, pick lists), and any text the person has highlighted.
 * Never the page as a whole: these systems show manual excerpts that their terms
 * do not allow to be passed on, and what is returned here goes to an AI provider.
 * Given an id, remembers the fields for `fillFields`.
 */
export function readPage(snapshotId) {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SELECT', 'TEXTAREA']);
  // Signing, certifying and closing stay with the mechanic, so these are never offered.
  const OFF_LIMITS =
    /\b(sign(ed|ature|atures|s)?([ -]?(off|by))?|initials?|certif\w*|cert|licen[sc]e|pass(word|code|phrase)|pin|otp|rts|return(ed)? to service|rel(ease|eased) to service|airworth\w*|approv\w*|accept(ed|ance)?|inspected|inspector|performed by|completed by|closed( by)?|close ?out|technician|c\/w|cw|compl(ied|iance)|social security|ssn|card number|cvv)\b/i;
  // Who did or checked the work, and when it was finished, are part of signing for it.
  const WHO_OR_DONE =
    /\b(mechanic|repairman|employee|user ?(id|name)|authori[sz]ed|released by|verified|checked by|accomplished by|complet(ed|ion)|buy ?back)\b|\ba ?& ?p\b|\bia ?(#|(no|nbr|num|number)\b)/i;
  // Worth knowing, but closing an item is the mechanic's to do.
  const READ_ONLY = /\b(status|disposition)\b/i;
  // The record's own number. Changing it would detach the entry from its record.
  const RECORD_NUMBER =
    /\b(disc(repancy)?|squawk|w(ork)? ?o(rder)?)\b\.? ?(#|(no|nbr|num|number)\b)/i;
  // Ids made up by the page's toolkit say nothing about what a field is for.
  const GENERATED = /^(ext-|x-|ctl\d)/i;
  const FILLABLE_INPUTS = new Set([
    'text',
    'search',
    'number',
    'date',
    'datetime-local',
    'time',
    '',
  ]);
  // Some systems hide other tabs by parking them far off the left edge.
  const visible = (el) =>
    (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true })) &&
    el.getBoundingClientRect().right + window.scrollX >= 0;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  const textOf = (el) => {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = clean(node.nodeValue);
        if (t) parts.push(t);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (SKIP.has(node.tagName) || !visible(node)) return;
        node.childNodes.forEach(walk);
      }
    };
    if (el) walk(el);
    return parts.join('\n');
  };

  const labelOf = (el) => {
    const fromIds = (el.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .map((id) => id && document.getElementById(id)?.textContent)
      .join(' ');
    const labels = [...(el.labels || [])]
      .map((l) => {
        // "Description (Find Matching Description)": the link is not part of the name.
        const links = [...l.querySelectorAll('a')].map((a) => clean(a.textContent)).filter(Boolean);
        return links
          .reduce((text, link) => text.replace(link, ''), clean(textOf(l)))
          .replace(/\(\s*\)/g, '');
      })
      .join(' ');
    // Older systems lay forms out as tables, with the label in the cell before.
    const beside = el.closest('td, dd')?.previousElementSibling;
    return clean(
      labels ||
        el.getAttribute('aria-label') ||
        fromIds ||
        textOf(beside) ||
        el.placeholder ||
        el.getAttribute('aria-placeholder') ||
        el.dataset.placeholder ||
        el.title ||
        [el.name, el.id].find((name) => name && !GENERATED.test(name))
    )
      .replace(/\s*:$/, '')
      .slice(0, 120);
  };

  const fields = [];
  const details = [];
  let ticks = 0;
  const elements = new Map();
  for (const el of document.querySelectorAll('input, textarea, select, [contenteditable]')) {
    // A box with formatting buttons is a page element you can type in, not a form field.
    const rich = !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    if (rich && (!el.isContentEditable || el.parentElement?.isContentEditable)) continue;
    const type = rich
      ? 'textarea'
      : el.tagName === 'INPUT'
        ? (el.getAttribute('type') || '').toLowerCase()
        : el.tagName.toLowerCase();
    // Tick boxes are read, never ticked.
    const tick = type === 'checkbox' && (el.labels?.length || el.getAttribute('aria-label'));
    if (el.tagName === 'INPUT' && !FILLABLE_INPUTS.has(type) && !tick) continue;
    if (!visible(el)) continue;
    const label = labelOf(el);
    const names = [label, el.name, el.id, el.title, el.placeholder, el.autocomplete]
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_.:[\]]+/g, ' ');
    if (!label || OFF_LIMITS.test(names) || WHO_OR_DONE.test(names)) continue;
    if (tick) {
      if (ticks < 20 && details.length < 60)
        details.push({ label, value: el.checked ? 'Yes' : 'No' });
      ticks += 1;
      continue;
    }
    // ExtJS pick lists and calendars hold a code behind the text, so typing is not choosing.
    const trigger = el.parentElement?.querySelector(
      ':scope > .x-form-trigger, :scope > span > .x-form-trigger'
    );
    // ExtJS shows its hint text as the value of an empty field.
    const value = rich
      ? el.innerText
          .replace(/\u00a0/g, ' ')
          .trim()
          .slice(0, 2000)
      : el.classList.contains('x-form-empty-field')
        ? ''
        : el.value.slice(0, 2000);
    if (
      el.disabled ||
      el.readOnly ||
      READ_ONLY.test(names) ||
      RECORD_NUMBER.test(names) ||
      (trigger && visible(trigger))
    ) {
      // Long locked text is often a manual excerpt, which must stay on the page.
      const shown = clean(type === 'select' ? el.selectedOptions[0]?.text : value);
      if (type !== 'textarea' && shown && shown.length <= 200 && details.length < 60)
        details.push({ label, value: shown });
      continue;
    }
    if (fields.length >= 80) continue;
    const ref = String(fields.length);
    elements.set(ref, el);
    fields.push({
      ref,
      label,
      type: type || 'text',
      value,
      ...(el.maxLength > 0 ? { maxLength: el.maxLength } : {}),
      ...(type === 'select'
        ? {
            options: [...el.options]
              .slice(0, 60)
              .map((o) => ({ value: o.value, label: clean(o.text) })),
          }
        : {}),
    });
  }

  // Reading to answer a question must not spoil a draft waiting to be filled in.
  if (snapshotId) window.__aerogapSnapshot = { id: snapshotId, href: location.href, elements };
  return {
    selection: String(window.getSelection() ?? '')
      .trim()
      .slice(0, 6000),
    fields,
    details,
  };
}

/**
 * Rows of the lists on the page (due lists, work orders, squawks) that bear on a
 * question, closest match first. Only short cells count, so manual text shown in a
 * table stays on the page, and columns naming who signed or inspected are left out.
 * With `onlyMatches`, rows that share no word with the question are left out too.
 * With `asCells`, every row comes back cell by cell, for AeroGap's own records and not for AI.
 * `fresh` counts the rows given that were not on the page at the last reading, so a lookup
 * can tell a list drawn again with the same rows from one that has not answered yet.
 */
export function findRows(question, earlier, onlyMatches, asCells) {
  const MAX_ROWS = 60;
  const MAX_CHARS = 9000;
  const MAX_CELL = 250;
  const PEOPLE =
    /\b(sign(ed|ature|-?off)?|initials?|certif\w*|cert|licen[sc]e|inspect(or|ed)|approved|technician|mechanic|repairman|authori[sz]ed|verified|checked by|released by|accomplished by|performed by|completed by|closed by|entered by|employee|password|ssn)\b/i;
  const COMMON = new Set(
    'the and for are was this that what when where which who how does did has have with from any all its due next task item work order squawk show tell about there page list open'.split(
      ' '
    )
  );
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const visible = (el) =>
    (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true })) &&
    el.getBoundingClientRect().right + window.scrollX >= 0;
  const words = (s) => [
    ...new Set(
      (s || '')
        .toLowerCase()
        .split(/[^a-z0-9/-]+/)
        .map((w) => w.replace(/^[-/]+|[-/]+$/g, ''))
        .filter((w) => w.length > 2 && !COMMON.has(w))
        // So "discrepancies" finds "Discrepancy".
        .map((w) => (/\d/.test(w) ? w : w.replace(/(ies|y|s)$/, '')))
    ),
  ];
  const asked = words(question);
  const before = words(earlier);
  // A task, record or part number names one thing; only rows showing it are wanted.
  const numbers = asked.filter((w) => /\d/.test(w) && w.length >= 4);

  const overdue = /\b(overdue|past due|late|expired)\b/i.test(question);
  const due = overdue || /\b(due|remain\w*|coming up|expir\w*)\b/i.test(question);

  // The page cannot change while this runs, so what a whole list shares is looked up
  // once and not again for each of its rows, which on a long list took seconds.
  const once = (find) => {
    const known = new Map();
    return (key) => {
      if (!known.has(key)) known.set(key, find(key));
      return known.get(key);
    };
  };
  /** Headings with their text, and by column number where the page gives one. */
  const headings = (els) => {
    const texts = els.map((el) => clean(el.textContent));
    const byColumn = new Map();
    els.forEach((el, i) => {
      const column = el.getAttribute('aria-colindex');
      if (column && !byColumn.has(column)) byColumn.set(column, texts[i]);
    });
    return { texts, byColumn };
  };
  const NONE = headings([]);
  const headsInGrid = once((grid) =>
    headings([...grid.querySelectorAll('.x-grid3-hd-inner, .x-column-header, [role=columnheader]')])
  );
  const headsInTable = once((table) =>
    headings([...(table.querySelector('tr:has(> th)')?.children ?? [])])
  );
  /**
   * Kendo, Telerik and DataTables keep the headings in a table of their own just above.
   * Only a table holding nothing but headings, directly before this one, with the same
   * number of columns (checked for each row), is sure to belong to it.
   */
  const tableBefore = new Map(
    [...document.querySelectorAll('table')].map((table, i, all) => [table, all[i - 1]])
  );
  const headsAbove = once((table) => {
    const before = tableBefore.get(table);
    for (let el = table.parentElement, i = 0; el && i < 4; el = el.parentElement, i += 1) {
      if (!before || !el.contains(before)) continue;
      if (before.contains(table) || before.querySelector('td')) return NONE;
      return headings([...before.querySelectorAll('th')]);
    }
    return NONE;
  });
  /** Heading cells anywhere under an element, with where they stand on the page. */
  const headsUnder = once((el) =>
    [...el.querySelectorAll('td[class*=header]')].filter(visible).map((head) => {
      const { left, right } = head.getBoundingClientRect();
      return { head, left, right };
    })
  );
  const TITLE = '.x-panel-header-text, .x-title-text';
  /** The title of the closest panel that has one. */
  const panelTitle = once((panel) => {
    const title = panel.querySelector(TITLE);
    if (title) return title.textContent;
    const outer = panel.parentElement?.closest('.x-panel');
    return outer ? panelTitle(outer) : undefined;
  });

  const found = [];
  const taken = new Set();
  // Newer products draw lists with no table tags at all, only roles.
  for (const tr of document.querySelectorAll('tr, [role=row]:not(tr)')) {
    if (!visible(tr) || tr.querySelector('textarea, select, input:not([type=checkbox])')) continue;
    // MyCMP puts a one-row table inside some cells. A cell holding more than that is page layout.
    if (taken.has(tr.parentElement.closest('tr'))) continue;
    const all =
      tr.tagName === 'TR'
        ? [...tr.children]
        : [...tr.querySelectorAll('[role=gridcell], [role=cell], [role=rowheader]')];
    const layout = all.some(
      (td) =>
        td.querySelectorAll('tr').length > 1 &&
        (td.querySelector('th, .x-grid3-hd-inner') || clean(td.textContent).length > 120)
    );
    if (layout) continue;
    const grid = tr.closest('.x-grid3, .x-grid, [role=grid]');
    const table = tr.closest('table');
    // ExtJS keeps a list's headings and each of its rows in tables of their own.
    let heads = grid ? headsInGrid(grid) : NONE;
    if (!heads.texts.length && table) heads = headsInTable(table);
    if (!heads.texts.length && table) {
      heads = headsAbove(table);
      if (heads.texts.length !== all.length) heads = NONE;
    }
    if (tr.querySelector('th, .x-grid3-hd-inner, [role=columnheader], :scope > td[class*=header]'))
      continue;
    // MyCMP's task page keeps the headings in a table of their own, with other column
    // counts, so there a heading belongs to the cells it stands over.
    let over = [];
    for (
      let el = table?.parentElement, i = 0;
      !heads.texts.length && el && i < 6;
      el = el.parentElement, i += 1
    ) {
      over = headsUnder(el).filter(({ head }) => !tr.contains(head));
      if (over.length) break;
    }
    const headOver = (td) => {
      const box = td.getBoundingClientRect();
      const middle = (box.left + box.right) / 2;
      const above = over.find(({ left, right }) => left <= middle && middle <= right);
      return above ? clean(above.head.textContent) : '';
    };
    const cells = all
      .map((td, i) => {
        // The heading only counts when every column has one, or it could label the wrong cell.
        const column = td.getAttribute('aria-colindex');
        const head =
          (column ? heads.byColumn.get(column) : undefined) ??
          (heads.texts.length === all.length ? heads.texts[i] : headOver(td));
        return { head, text: visible(td) ? clean(td.textContent) : '' };
      })
      .filter(({ head, text }) => text && text.length <= MAX_CELL && !PEOPLE.test(head));
    const text = cells.map((c) => (c.head ? `${c.head}: ${c.text}` : c.text)).join(' | ');
    if (cells.length < 2 || !/[a-z]{3}/i.test(text)) continue;
    taken.add(tr);
    const panel = tr.closest('.x-panel');
    const name = clean((panel && panelTitle(panel)) ?? table?.caption?.textContent).slice(0, 60);
    const row = name ? `[${name}] ${text}` : text;
    const low = row.toLowerCase();
    const left = cells.find((c) => /remain|due/i.test(c.head))?.text;
    const score =
      asked.filter((w) => low.includes(w)).length * 10 +
      before.filter((w) => low.includes(w)).length +
      // A real list has headings; a calendar or a menu mostly does not.
      (cells.some((c) => c.head) ? 5 : 0) +
      (due && left ? 5 : 0) +
      (overdue && /^-\s*\d/.test(left ?? '') ? 20 : 0);
    found.push({ row, low, score, list: name, cells, tr });
    if (asCells && found.length === 500) break;
  }
  if (asCells) return found.map(({ list, cells }) => ({ list, cells }));

  const exact = numbers.length ? found.filter((r) => numbers.some((n) => r.low.includes(n))) : [];
  let wanted = exact.length ? exact : [...found].sort((a, b) => b.score - a.score);
  if (onlyMatches) wanted = wanted.filter((r) => asked.some((w) => r.low.includes(w)));
  const rows = [];
  let size = 0;
  const seen = (window.__aerogapRows ??= new WeakSet());
  let fresh = 0;
  for (const { row, tr } of wanted) {
    if (rows.length >= MAX_ROWS || size + row.length > MAX_CHARS) break;
    if (rows.includes(row)) continue;
    rows.push(row);
    size += row.length;
    if (!seen.has(tr)) fresh += 1;
    seen.add(tr);
  }
  return { rows, total: found.length, fresh };
}

/**
 * Which aircraft the page is about. `labelled` comes from a "Reg #" or "Tail"
 * label, or a CAMP discrepancy number, and names the open record; `seen` is every known tail showing anywhere,
 * which in some systems is a menu of the whole fleet.
 */
export function aircraftOnPage(tails) {
  const parts = [];
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue.replace(/\s+/g, ' ').trim();
      if (text) parts.push(text);
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA'].includes(node.tagName)) return;
      if (node.checkVisibility && !node.checkVisibility({ visibilityProperty: true })) return;
      const box = node.getBoundingClientRect();
      if (box.width && box.right + window.scrollX < 0) return; // parked off screen
      // A fleet dropdown lists every aircraft; only the one picked counts.
      if (node.tagName === 'SELECT') parts.push(node.selectedOptions[0]?.text ?? '');
      else if (node.tagName === 'INPUT') {
        if (['text', 'search'].includes(node.type)) parts.push(node.value);
      } else node.childNodes.forEach(walk);
    }
  };
  if (document.body) walk(document.body);
  const text = parts.join('\n').toUpperCase();

  const labelled = [];
  const LABEL =
    /(?:^|\n)(?:(?:A\/C|AIRCRAFT) )?(?:REG(?:ISTRATION)?\.?|TAIL)(?: ?(?:#|NO\.?|NUMBER|MARK))?\s*:?\s*([A-Z0-9-]{2,10})(?=\s|$)(?:\s+(?:SERIAL|S\/N)(?: ?(?:#|NO\.?|NUMBER))?\s*:?\s*([A-Z0-9-]{2,20})(?=\s|$))?/g;
  for (const [, tail, serial = ''] of text.matchAll(LABEL)) {
    // A registration has a digit or a hyphen; "REGISTRATION EXPIRES" does not.
    if (/[\d-]/.test(tail)) labelled.push({ tail, serial });
  }
  // CAMP numbers a discrepancy with its tail and date: N123AB-261202-2.
  const RECORD =
    /(?:^|\n)([A-Z0-9][A-Z0-9-]{1,9}?)-\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])-\d{1,3}(?=\s|$)/g;
  for (const [, tail] of text.matchAll(RECORD)) {
    if (/[A-Z]/.test(tail) && /[\d-]/.test(tail)) labelled.push({ tail, serial: '' });
  }
  const seen = tails.filter((tail) => {
    const chars = tail.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return chars && new RegExp(`(^|[^A-Z0-9])${[...chars].join('-?')}($|[^A-Z0-9])`).test(text);
  });
  return { labelled, seen };
}

/**
 * Types approved values into fields from the matching `readPage`. Refuses any
 * field whose page or value changed since it was read.
 */
export function fillFields(snapshotId, items) {
  const snapshot = window.__aerogapSnapshot;
  // Typing the way a person would, so the editor keeps its own record in step.
  const fillRich = async (el, ref, value, expect) => {
    const shown = () => el.innerText.replace(/\u00a0/g, ' ').trim();
    const flat = (s) => s.replace(/\s+/g, ' ').trim();
    if (!el.isContentEditable) return { ref, ok: false, reason: 'The field is locked.' };
    if (shown().slice(0, 2000) !== expect)
      return { ref, ok: false, reason: 'Someone edited this field.' };
    const before = flat(shown());
    el.focus();
    window.getSelection().selectAllChildren(el);
    document.execCommand('insertText', false, value);
    // Editors that keep their own copy of the text can undo a change a moment later.
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (flat(shown()) === flat(value)) return { ref, ok: true, id: el.id };
    if (flat(shown()) !== before) document.execCommand('undo');
    const reason =
      flat(shown()) === before
        ? 'The page did not accept this value.'
        : 'The page changed this text. Check it before saving.';
    return { ref, ok: false, reason };
  };
  const results = items.map(({ ref, value, expect }) => {
    const el = snapshot?.elements.get(ref);
    if (!el || snapshot.id !== snapshotId || snapshot.href !== location.href || !el.isConnected) {
      return { ref, ok: false, reason: 'The page changed.' };
    }
    if (el.disabled || el.readOnly) return { ref, ok: false, reason: 'The field is locked.' };
    if (!('value' in el)) return fillRich(el, ref, value, expect);
    const current = el.classList.contains('x-form-empty-field') ? '' : el.value.slice(0, 2000);
    if (current !== expect) return { ref, ok: false, reason: 'Someone edited this field.' };
    const refused = { ref, ok: false, reason: 'The page did not accept this value.' };
    const same = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
    // The native setter, so pages built with React and similar notice the change.
    const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
    // A date, number or list field goes blank when given something it cannot hold, so
    // try the value on a copy first and leave the real one alone.
    const copy = el.cloneNode(true);
    set.call(copy, value);
    if (!same(copy.value, value)) return refused;
    const before = el.value;
    const put = (text) => {
      set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    put(value);
    if (same(el.value, value)) return { ref, ok: true, id: el.id };
    // The page itself changed or cleared it. Put back what was there.
    put(before);
    return refused;
  });
  return results.some((r) => r instanceof Promise) ? Promise.all(results) : results;
}

/**
 * Runs with the page's own scripts. ExtJS fields can keep a saved value apart
 * from the text on screen, so without this a filled box could save its old text.
 * Returns the ids of fields that did not take the new text.
 */
export function syncExtFields(ids) {
  const getCmp = window.Ext?.getCmp;
  if (typeof getCmp !== 'function') return [];
  return ids.filter((id) => {
    const field = getCmp.call(window.Ext, id);
    const el = document.getElementById(id);
    if (!el || typeof field?.setValue !== 'function') return false;
    const text = el.value;
    try {
      field.setValue(text);
      return el.value !== text || String(field.getValue() ?? '') !== text;
    } catch {
      return true;
    }
  });
}

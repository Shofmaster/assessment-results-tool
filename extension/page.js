/**
 * Functions run inside the maintenance software's page. Chrome copies each one
 * across on its own, so none may use anything defined outside itself.
 *
 * They read and they fill. Nothing here clicks, submits or presses a key, so
 * saving and signing can only be done by the person at the keyboard.
 */

/**
 * The fields that may be filled, the short form values that may only be read
 * (`details`: status, record number, pick lists), and any text the person has highlighted.
 * Never the page as a whole: these systems show manual excerpts that their terms
 * do not allow to be passed on, and what is returned here goes to an AI provider.
 * Remembers the fields for `fillFields`.
 */
export function readPage(snapshotId) {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SELECT', 'TEXTAREA']);
  // Signing, certifying and closing stay with the mechanic, so these are never offered.
  const OFF_LIMITS =
    /\b(sign(ed|ature|atures|s)?([ -]?(off|by))?|initials?|certif\w*|cert|licen[sc]e|pass(word|code|phrase)|pin|otp|rts|return(ed)? to service|rel(ease|eased) to service|airworth\w*|approv\w*|accept(ed|ance)?|inspected|inspector|performed by|completed by|closed( by)?|close ?out|technician|c\/w|cw|compl(ied|iance)|social security|ssn|card number|cvv)\b/i;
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
        el.title ||
        [el.name, el.id].find((name) => name && !GENERATED.test(name))
    )
      .replace(/\s*:$/, '')
      .slice(0, 120);
  };

  const fields = [];
  const details = [];
  const elements = new Map();
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type =
      el.tagName === 'INPUT'
        ? (el.getAttribute('type') || '').toLowerCase()
        : el.tagName.toLowerCase();
    if (el.tagName === 'INPUT' && !FILLABLE_INPUTS.has(type)) continue;
    if (!visible(el)) continue;
    const label = labelOf(el);
    const names = [label, el.name, el.id, el.title, el.placeholder, el.autocomplete]
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_.:[\]]+/g, ' ');
    if (!label || OFF_LIMITS.test(names)) continue;
    // ExtJS pick lists and calendars hold a code behind the text, so typing is not choosing.
    const trigger = el.parentElement?.querySelector(
      ':scope > .x-form-trigger, :scope > span > .x-form-trigger'
    );
    // ExtJS shows its hint text as the value of an empty field.
    const value = el.classList.contains('x-form-empty-field') ? '' : el.value.slice(0, 2000);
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

  window.__aerogapSnapshot = { id: snapshotId, href: location.href, elements };
  return {
    selection: String(window.getSelection() ?? '')
      .trim()
      .slice(0, 6000),
    fields,
    details,
  };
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
  return items.map(({ ref, value, expect }) => {
    const el = snapshot?.elements.get(ref);
    if (!el || snapshot.id !== snapshotId || snapshot.href !== location.href || !el.isConnected) {
      return { ref, ok: false, reason: 'The page changed.' };
    }
    if (el.disabled || el.readOnly) return { ref, ok: false, reason: 'The field is locked.' };
    const current = el.classList.contains('x-form-empty-field') ? '' : el.value.slice(0, 2000);
    if (current !== expect) return { ref, ok: false, reason: 'Someone edited this field.' };
    // The native setter, so pages built with React and similar notice the change.
    const proto = Object.getPrototypeOf(el);
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value.replace(/\r\n/g, '\n') === value.replace(/\r\n/g, '\n')
      ? { ref, ok: true, id: el.id }
      : { ref, ok: false, reason: 'The page did not accept this value.' };
  });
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

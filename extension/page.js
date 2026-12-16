/**
 * Functions run inside the maintenance software's page. Chrome copies each one
 * across on its own, so none may use anything defined outside itself.
 *
 * They read and they fill. Nothing here clicks, submits or presses a key, so
 * saving and signing can only be done by the person at the keyboard.
 */

/**
 * The fields that may be filled, plus any text the person has highlighted.
 * Never the page as a whole: these systems show manual excerpts that their terms
 * do not allow to be passed on, and what is returned here goes to an AI provider.
 * Remembers the fields for `fillFields`.
 */
export function readPage(snapshotId) {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SELECT', 'TEXTAREA']);
  // Signing, certifying and closing stay with the mechanic, so these are never offered.
  const OFF_LIMITS =
    /\b(sign(ed|ature|atures|s)?([ -]?(off|by))?|initials?|certif\w*|cert|licen[sc]e|pass(word|code|phrase)|pin|otp|rts|return(ed)? to service|rel(ease|eased) to service|airworth\w*|approv\w*|accept(ed|ance)?|inspected|inspector|performed by|completed by|closed( by)?|close ?out|status|disposition|technician|c\/w|cw|compl(ied|iance)|social security|ssn|card number|cvv)\b/i;
  const FILLABLE_INPUTS = new Set([
    'text',
    'search',
    'number',
    'date',
    'datetime-local',
    'time',
    '',
  ]);
  const visible = (el) =>
    el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : true;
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
    const labels = [...(el.labels || [])].map((l) => textOf(l)).join(' ');
    // Older systems lay forms out as tables, with the label in the cell before.
    const beside = el.closest('td, dd')?.previousElementSibling;
    return clean(
      labels ||
        el.getAttribute('aria-label') ||
        fromIds ||
        textOf(beside) ||
        el.placeholder ||
        el.title ||
        el.name ||
        el.id
    ).slice(0, 120);
  };

  const fields = [];
  const elements = new Map();
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const type =
      el.tagName === 'INPUT'
        ? (el.getAttribute('type') || '').toLowerCase()
        : el.tagName.toLowerCase();
    if (el.tagName === 'INPUT' && !FILLABLE_INPUTS.has(type)) continue;
    if (el.disabled || el.readOnly || !visible(el)) continue;
    const label = labelOf(el);
    const names = [label, el.name, el.id, el.title, el.placeholder, el.autocomplete]
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_.:[\]]+/g, ' ');
    if (OFF_LIMITS.test(names)) continue;
    const ref = String(fields.length);
    elements.set(ref, el);
    fields.push({
      ref,
      label: label || 'Unnamed field',
      type: type || 'text',
      value: el.value.slice(0, 2000),
      ...(el.maxLength > 0 ? { maxLength: el.maxLength } : {}),
      ...(type === 'select'
        ? {
            options: [...el.options]
              .slice(0, 60)
              .map((o) => ({ value: o.value, label: clean(o.text) })),
          }
        : {}),
    });
    if (fields.length >= 80) break;
  }

  window.__aerogapSnapshot = { id: snapshotId, href: location.href, elements };
  return {
    selection: String(window.getSelection() ?? '')
      .trim()
      .slice(0, 6000),
    fields,
  };
}

/**
 * Which aircraft the page is about. `labelled` comes from a "Reg #" or "Tail"
 * label and names the open record; `seen` is every known tail showing anywhere,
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
    if (el.value.slice(0, 2000) !== expect)
      return { ref, ok: false, reason: 'Someone edited this field.' };
    // The native setter, so pages built with React and similar notice the change.
    const proto = Object.getPrototypeOf(el);
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value.replace(/\r\n/g, '\n') === value.replace(/\r\n/g, '\n')
      ? { ref, ok: true }
      : { ref, ok: false, reason: 'The page did not accept this value.' };
  });
}

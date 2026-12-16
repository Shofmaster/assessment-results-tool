import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript shipped to the browser as is
import { aircraftOnPage, fillFields, readPage } from '../../../extension/page.js';

type Field = { ref: string; label: string; value: string };
const read = (id = 's1') => readPage(id) as { selection: string; fields: Field[] };
const labels = () => read().fields.map((f) => f.label);

beforeEach(() => {
  document.body.innerHTML = `
    <p>Aircraft N650GA</p><script>secret()</script>
    <form id="f">
      <label for="d">Discrepancy</label><textarea id="d"></textarea>
      <table><tr><td>ATA</td><td><input name="x1"></td></tr></table>
      <label>Password <input type="password" value="hunter2"></label>
      <label>Inspector <input></label>
      <label>Work order status <select><option>Open</option><option>Closed</option></select></label>
      <input name="certificateNumber"><input name="techSignature"><input type="checkbox" name="agree">
      <label>Part on hand <input readonly value="1"></label>
      <button>Save</button>
    </form>`;
});

describe('reading the maintenance page', () => {
  it('offers ordinary fields and never signing, closing, password or locked ones', () => {
    expect(labels()).toEqual(['Discrepancy', 'ATA']);
  });

  it('reads status and locked values for questions, but never names, passwords or long locked text', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<label>Closed by <input readonly value="J Smith"></label><label>Task text <textarea readonly>AMM excerpt</textarea></label>`
    );
    const { details } = readPage('s1') as { details: Array<{ label: string; value: string }> };
    expect(details).toEqual([
      { label: 'Work order status', value: 'Open' },
      { label: 'Part on hand', value: '1' },
    ]);
  });

  it('returns page text only when it is highlighted', () => {
    document.body.insertAdjacentHTML('beforeend', '<p id="m">AMM excerpt</p><p id="q">HYD PRESS LOW</p>');
    window.getSelection()?.removeAllRanges();
    expect(JSON.stringify(read())).not.toMatch(/secret|hunter2|N650GA|AMM excerpt/);
    window.getSelection()?.selectAllChildren(document.getElementById('q')!);
    expect(read().selection).toBe('HYD PRESS LOW');
    expect(JSON.stringify(read())).not.toContain('AMM excerpt');
  });

  it.each(['Performed By', 'Sign-off', 'RTS', 'Return to service', 'A&P Cert No.', 'RII Inspected By', 'Initials', 'approvedBy', 'C/W Date', 'Technician', 'Compliance date'])(
    'treats "%s" as off limits',
    (label) => {
      document.body.innerHTML = `<label>${label.replace('&', '&amp;')} <input></label>`;
      expect(labels()).toEqual([]);
    }
  );

  it.each(['Assigned shop', 'Design data', 'Corrective action', 'Part number', 'Position'])('still offers "%s"', (label) => {
    document.body.innerHTML = `<label>${label} <input></label>`;
    expect(labels()).toEqual([label]);
  });
});

describe('finding the aircraft on the page', () => {
  it('matches whole registrations, with or without hyphens', () => {
    document.body.innerHTML = '<p>C-FABC and N650GAX</p><input value="n120cj">';
    expect(aircraftOnPage(['CFABC', 'N650GA', 'N120CJ']).seen).toEqual(['CFABC', 'N120CJ']);
  });

  it('counts only the chosen aircraft in a fleet dropdown', () => {
    document.body.innerHTML = '<select><option>N1AA</option><option selected>N2BB</option></select>';
    expect(aircraftOnPage(['N1AA', 'N2BB']).seen).toEqual(['N2BB']);
  });
});

describe('finding whose record is open', () => {
  const labelled = (html: string) => {
    document.body.innerHTML = html;
    return aircraftOnPage([]).labelled;
  };

  it('takes the labelled aircraft, not the fleet menu', () => {
    const menu = '<b>AIRCRAFT</b><a>N1289D</a><a>N9876</a><a>605DEMO</a>';
    expect(labelled(`${menu}<h4>Aircraft Info</h4><span>Reg #:</span> <span>605DEMO</span><span>Serial:</span><span>N-DEMO6</span>`)).toEqual([
      { tail: '605DEMO', serial: 'N-DEMO6' },
    ]);
  });

  it.each([
    ['<p>Registration: C-FABC</p>', 'C-FABC'],
    ['<table><tr><td>Tail Number</td><td><input value="n650ga"></td></tr></table>', 'N650GA'],
    ['<p>A/C Reg No. N12AB</p>', 'N12AB'],
  ])('reads %s', (html, tail) => {
    expect(labelled(html).map((a: { tail: string }) => a.tail)).toEqual([tail]);
  });

  it('ignores words that only look like a label', () => {
    expect(labelled('<p>Registration expires soon</p><p>Regular check</p><p>Tail rotor</p>')).toEqual([]);
  });
});

describe('a MyCMP discrepancy form', () => {
  const FORM = `
    <label for="ext-comp-1">Discrepancy#</label><input id="ext-comp-1" value="N12AB-261202-2">
    <label for="ext-comp-2"><b>Description</b> (<a href="#">Find Matching Description</a>)</label><textarea id="ext-comp-2"></textarea>
    <label for="ext-comp-3">Note</label><textarea id="ext-comp-3" class="x-form-empty-field">Type here</textarea>
    <input id="ext-comp-4">
    <label for="ext-comp-5">Reporting Source</label><div><input id="ext-comp-5"><span><img class="x-form-trigger x-form-arrow-trigger"></span></div>`;

  it('offers only named text fields, not the record number or pick lists', () => {
    document.body.innerHTML = FORM;
    const { fields } = readPage('s1') as { fields: { label: string; value: string }[] };
    expect(fields.map((f) => [f.label, f.value])).toEqual([
      ['Description', ''],
      ['Note', ''],
    ]);
  });

  it('knows the aircraft from the discrepancy number', () => {
    document.body.innerHTML = `<a>N9876</a>${FORM}`;
    expect(aircraftOnPage([]).labelled).toEqual([{ tail: 'N12AB', serial: '' }]);
    document.body.innerHTML = '<p>P/N 2-261202-1</p><p>05-20-00-801</p>';
    expect(aircraftOnPage([]).labelled).toEqual([]);
  });
});

describe('filling in', () => {
  it('fills, tells the page, and never submits or clicks', () => {
    const [d] = read().fields;
    const events: string[] = [];
    for (const type of ['input', 'change', 'click', 'submit', 'keydown'])
      document.addEventListener(type, (e) => events.push(e.type));
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit');
    expect(fillFields('s1', [{ ref: d.ref, value: 'Hyd leak', expect: '' }])).toMatchObject([{ ref: d.ref, ok: true }]);
    expect((document.getElementById('d') as HTMLTextAreaElement).value).toBe('Hyd leak');
    expect(events).toEqual(['input', 'change']);
    expect(submit).not.toHaveBeenCalled();
  });

  it('refuses when the field was edited, the page moved on, or the read is old', () => {
    const [d] = read().fields;
    const el = document.getElementById('d') as HTMLTextAreaElement;
    const item = [{ ref: d.ref, value: 'new', expect: '' }];
    el.value = 'typed by a person';
    expect(fillFields('s1', item)[0].ok).toBe(false);
    expect(el.value).toBe('typed by a person');
    el.value = '';
    expect(fillFields('older', item)[0].ok).toBe(false);
    window.history.pushState({}, '', '/next-record');
    expect(fillFields('s1', item)[0].ok).toBe(false);
    read('s2');
    el.remove();
    expect(fillFields('s2', item)[0].ok).toBe(false);
    expect(el.value).toBe('');
  });
});

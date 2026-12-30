import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript shipped to the browser as is
import { aircraftOnPage, fillFields, findRows, readPage } from '../../../extension/page.js';
import { isOldExtension } from '../../services/cmp/bridge';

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
    document.body.insertAdjacentHTML(
      'beforeend',
      '<p id="m">AMM excerpt</p><p id="q">HYD PRESS LOW</p>'
    );
    window.getSelection()?.removeAllRanges();
    expect(JSON.stringify(read())).not.toMatch(/secret|hunter2|N650GA|AMM excerpt/);
    window.getSelection()?.selectAllChildren(document.getElementById('q')!);
    expect(read().selection).toBe('HYD PRESS LOW');
    expect(JSON.stringify(read())).not.toContain('AMM excerpt');
  });

  it.each([
    'Performed By',
    'Sign-off',
    'RTS',
    'Return to service',
    'A&P Cert No.',
    'RII Inspected By',
    'Initials',
    'approvedBy',
    'C/W Date',
    'Technician',
    'Compliance date',
  ])('treats "%s" as off limits', (label) => {
    document.body.innerHTML = `<label>${label.replace('&', '&amp;')} <input></label>`;
    expect(labels()).toEqual([]);
  });

  it.each(['Assigned shop', 'Design data', 'Corrective action', 'Part number', 'Position'])(
    'still offers "%s"',
    (label) => {
      document.body.innerHTML = `<label>${label} <input></label>`;
      expect(labels()).toEqual([label]);
    }
  );
});

describe('finding the aircraft on the page', () => {
  it('matches whole registrations, with or without hyphens', () => {
    document.body.innerHTML = '<p>C-FABC and N650GAX</p><input value="n120cj">';
    expect(aircraftOnPage(['CFABC', 'N650GA', 'N120CJ']).seen).toEqual(['CFABC', 'N120CJ']);
  });

  it('counts only the chosen aircraft in a fleet dropdown', () => {
    document.body.innerHTML =
      '<select><option>N1AA</option><option selected>N2BB</option></select>';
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
    expect(
      labelled(
        `${menu}<h4>Aircraft Info</h4><span>Reg #:</span> <span>605DEMO</span><span>Serial:</span><span>N-DEMO6</span>`
      )
    ).toEqual([{ tail: '605DEMO', serial: 'N-DEMO6' }]);
  });

  it.each([
    ['<p>Registration: C-FABC</p>', 'C-FABC'],
    ['<table><tr><td>Tail Number</td><td><input value="n650ga"></td></tr></table>', 'N650GA'],
    ['<p>A/C Reg No. N12AB</p>', 'N12AB'],
  ])('reads %s', (html, tail) => {
    expect(labelled(html).map((a: { tail: string }) => a.tail)).toEqual([tail]);
  });

  it('ignores words that only look like a label', () => {
    expect(
      labelled('<p>Registration expires soon</p><p>Regular check</p><p>Tail rotor</p>')
    ).toEqual([]);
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

describe('spotting an extension that needs a reload', () => {
  const page = { snapshotId: '', title: '', host: '', aircraft: null, selection: '', fields: [] };
  it('knows an old one by the missing rows, not by an empty list', () => {
    expect(isOldExtension(page)).toBe(true);
    expect(isOldExtension({ ...page, rows: [] })).toBe(false);
  });
});

describe('finding list rows for a question', () => {
  // ExtJS draws the headings and every row as separate tables.
  const row = (...cells: string[]) =>
    `<div class="x-grid3-row"><table><tr>${cells.map((c) => `<td><div>${c}</div></td>`).join('')}</tr></table></div>`;
  const heads = ['', 'ATA Code', 'Description', 'Remains', 'Inspector'];
  const GRID = `<div class="x-panel"><span class="x-panel-header-text">Due List</span><div class="x-grid3">
    <table><tr>${heads.map((h) => `<td><div class="x-grid3-hd-inner">${h}</div></td>`).join('')}</tr></table>
    ${row('', '282651 (P)', 'MAIN FUEL BOOST PUMP (LEFT)', '119.8 HRS', 'J Smith')}
    ${row('', '282653 (P)', 'ALTERNATE FUEL BOOST PUMP (LEFT)', '119.8 HRS (+50 HRS)', 'J Smith')}
    ${row('', '237004', 'COCKPIT VOICE RECORDER', '-46d', 'J Smith')}
    ${row('', '05-20-00', `AMM ${'excerpt '.repeat(60)}`, '46d', 'J Smith')}
  </div></div><table><tr><td>1</td><td>2</td></tr></table>`;
  const ask = (q: string, earlier = '') => {
    document.body.innerHTML = GRID;
    return findRows(q, earlier) as { rows: string[]; total: number };
  };

  it('returns just the row for a task number, with its headings', () => {
    expect(ask('when is task 282653 due')).toEqual({
      rows: [
        '[Due List] ATA Code: 282653 (P) | Description: ALTERNATE FUEL BOOST PUMP (LEFT) | Remains: 119.8 HRS (+50 HRS)',
      ],
      total: 4,
      fresh: 1,
    });
  });

  it('says when the rows it gives were drawn again since the last reading', () => {
    const list = '<table><tr><td>VOR CHECK</td><td>3d</td></tr></table>';
    document.body.innerHTML = list;
    expect(findRows('vor', '').fresh).toBe(1);
    expect(findRows('vor', '').fresh).toBe(0);
    document.body.innerHTML = list;
    expect(findRows('vor', '')).toEqual({ rows: ['VOR CHECK | 3d'], total: 1, fresh: 1 });
  });

  it('reads the way MyCMP builds its lists, with small tables inside cells', () => {
    const task = (n: string, what: string, left: string) =>
      `<tr role="option"><td><input type="checkbox"><label></label></td><td><table><tr><td><div></div></td></tr></table></td><td>${n}</td><td>Airframe</td><td>${what}</td><td><table><tr><td>${left}</td><td>icon</td></tr></table></td></tr>`;
    document.body.innerHTML = `<table><tr><td><div class="x-panel"><div class="x-title"><div class="x-title-text">Due List</div></div>
      <table><tr><th></th><th></th><th>ATA Code</th><th>Logbook</th><th>Description</th><th>Remains</th></tr>
      ${task('282653 (P)', 'FUEL LEAK CHECK', '119.8 HRS (+50 HRS)')}${task('345004', 'VOR CHECK', '-87d')}</table></div></td><td>side</td></tr></table>`;
    expect(findRows('when is task 282653 due', '').rows).toEqual([
      expect.stringMatching(
        /^\[Due List\] ATA Code: 282653 \(P\) \| Logbook: Airframe \| Description: FUEL LEAK CHECK \| Remains: 119\.8 HRS \(\+50 HRS\)/
      ),
    ]);
    expect(findRows('what is overdue', '').total).toBe(2);
    // Overdue rows come before the rest of the list.
    expect(findRows('what is overdue', '').rows[0]).toContain('345004');
  });

  it('puts the closest rows first, and follows on from the last question', () => {
    expect(ask('is the voice recorder overdue').rows[0]).toContain('237004');
    expect(ask('how many hours is that', 'when is task 282653 due').rows[0]).toContain('282653');
    expect(ask('what is overdue').rows).toHaveLength(4);
  });

  it('puts lists ahead of a calendar, and matches a list by its name', () => {
    document.body.innerHTML = `<table><tr><td>Sun</td><td>Mon</td></tr></table>
      <table><caption>Due List</caption><tr><th>Task</th><th>Remains</th></tr><tr><td>VOR CHECK</td><td>3d</td></tr></table>
      <table><caption>Discrepancy</caption><tr><th>Item</th><th>Category</th></tr><tr><td>UPDATE W&amp;B</td><td>Non-Def</td></tr></table>`;
    const { rows } = findRows('which discrepancies do we have', '') as { rows: string[] };
    expect(rows[0]).toContain('UPDATE W&B');
    expect(rows.at(-1)).toContain('Sun');
  });

  it('leaves out names and long text', () => {
    expect(JSON.stringify(ask('what is due'))).not.toMatch(/Smith|excerpt/);
  });

  it('returns every row cell by cell for the records, still without names', () => {
    document.body.innerHTML = GRID;
    const rows = findRows('', '', false, true);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toEqual({
      list: 'Due List',
      cells: [
        { head: 'ATA Code', text: '282653 (P)' },
        { head: 'Description', text: 'ALTERNATE FUEL BOOST PUMP (LEFT)' },
        { head: 'Remains', text: '119.8 HRS (+50 HRS)' },
      ],
    });
    expect(JSON.stringify(rows)).not.toMatch(/Smith|excerpt/);
  });

  it('looks up what a list shares once, however many rows it has', () => {
    const lookups = (count: number) => {
      document.body.innerHTML = GRID.replace(
        '</div></div><table>',
        `${row('', '345004', 'VOR CHECK', '3d', 'J Smith').repeat(count)}</div></div><table>`
      );
      const grid = document.querySelector('.x-grid3')!;
      const panel = document.querySelector('.x-panel')!;
      const spies = [
        vi.spyOn(grid, 'querySelectorAll'),
        vi.spyOn(panel, 'querySelectorAll'),
        vi.spyOn(panel, 'querySelector'),
      ];
      expect(findRows('', '').total).toBe(4 + count);
      return spies.reduce((n, spy) => n + spy.mock.calls.length, 0);
    };
    expect(lookups(40)).toBe(lookups(1));
  });

  it('sends at most 500 rows for the records', () => {
    document.body.innerHTML = `<table><tr><th>Task</th><th>Remains</th></tr>${Array.from({ length: 510 }, (_, i) => `<tr><td>CHECK ${i}</td><td>${i}d</td></tr>`).join('')}</table>`;
    const rows = findRows('', '', false, true);
    expect(rows).toHaveLength(500);
    expect(rows.at(-1).cells[0].text).toBe('CHECK 499');
  });

  it('names a list by the closest panel that has a title', () => {
    const list = '<table><tr><td>VOR CHECK</td><td>3d</td></tr></table>';
    document.body.innerHTML = `<div class="x-panel"><span class="x-title-text">Due List</span>
      <div class="x-panel"><div class="x-panel">${list}</div></div>
      <div class="x-panel"><span class="x-title-text">Squawks</span>${list}</div></div>`;
    expect(findRows('vor', '').rows).toEqual([
      '[Due List] VOR CHECK | 3d',
      '[Squawks] VOR CHECK | 3d',
    ]);
  });

  it('does not guess headings it cannot line up', () => {
    document.body.innerHTML =
      '<table><tr><th>Task</th></tr><tr><td>282653</td><td>FUEL LEAK CHECK</td></tr></table>';
    expect(findRows('282653', '').rows).toEqual(['282653 | FUEL LEAK CHECK']);
  });
});

describe('filling in', () => {
  it('fills, tells the page, and never submits or clicks', () => {
    const [d] = read().fields;
    const events: string[] = [];
    for (const type of ['input', 'change', 'click', 'submit', 'keydown'])
      document.addEventListener(type, (e) => events.push(e.type));
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit');
    expect(fillFields('s1', [{ ref: d.ref, value: 'Hyd leak', expect: '' }])).toMatchObject([
      { ref: d.ref, ok: true },
    ]);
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

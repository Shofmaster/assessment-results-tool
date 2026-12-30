import { expect, test } from '@playwright/test';
import { startRig, type Reply, type Rig } from './harness';
import { DIV_GRID, EXTJS, FRAMED, SPLIT_HEADER, SQUAWK_FORM } from './pages';

let rig: Rig;
test.beforeAll(async () => {
  rig = await startRig();
});
test.afterAll(async () => {
  await rig?.close();
});

const fill = (page: Reply, values: Record<string, string>, extra: object = {}) => ({
  type: 'fill',
  snapshotId: page.snapshotId,
  tail: 'N650GA',
  otherTails: ['N9876'],
  confirmedOtherTails: false,
  items: Object.entries(values).map(([label, value]) => {
    const field = page.fields.find((f: Reply) => f.label.startsWith(label));
    return { ref: field.ref, value, expect: field.value };
  }),
  ...extra,
});

test.describe('answering from lists', () => {
  for (const [name, html] of [
    ['ExtJS lists (CAMP style)', EXTJS],
    ['split-header tables (Kendo, DataTables)', SPLIT_HEADER],
    ['grids with no table tags (AG Grid, MUI)', DIV_GRID],
  ] as const) {
    test(`${name}: finds a task and what remains`, async () => {
      const { ask } = await rig.open(html);
      const { page } = await ask({ type: 'read', question: 'when is task 282653 due' });
      expect(page.aircraft.tail).toBe('N650GA');
      expect(page.rows).toHaveLength(1);
      expect(page.rows[0]).toMatch(/282653.*FUEL LEAK CHECK.*Remain\w*: 119\.8 HRS/);
    });

    test(`${name}: puts overdue first, and leaves out names`, async () => {
      const { ask } = await rig.open(html);
      const { page } = await ask({ type: 'read', question: 'what is overdue' });
      expect(page.rows[0]).toContain('VOR CHECK');
      expect(JSON.stringify(page)).not.toContain('Smith');
    });
  }

  test('keeps two split-header lists apart, and never borrows headings from another list', async () => {
    const list = (heads: string[], cells: string[]) =>
      `<div><div><table><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></table></div>
       <div><table><tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr></table></div></div>`;
    const { ask } = await rig.open(
      list(['Task', 'Remaining'], ['VOR CHECK', '3d']) +
        list(['Part', 'On hand'], ['VOR ANTENNA', '2']) +
        '<table><tr><td>VOR NOTE</td><td>plain</td></tr></table>'
    );
    const { page } = await ask({ type: 'read', question: 'vor' });
    expect([...page.rows].sort()).toEqual([
      'Part: VOR ANTENNA | On hand: 2',
      'Task: VOR CHECK | Remaining: 3d',
      'VOR NOTE | plain',
    ]);
  });

  test('lines up a grid that only draws some of its columns', async () => {
    const at = (role: string, n: number, t: string) =>
      `<div role="${role}" aria-colindex="${n}">${t}</div>`;
    const { ask } = await rig.open(`<div role="grid">
      <div role="row">${['Task', 'Zone', 'Signed By', 'Remaining'].map((t, i) => at('columnheader', i + 1, t)).join('')}</div>
      <div role="row">${at('gridcell', 1, 'VOR CHECK')}${at('gridcell', 3, 'J Smith')}${at('gridcell', 4, '3d')}</div></div>`);
    const { page } = await ask({ type: 'read', question: 'vor' });
    expect(page.rows).toEqual(['Task: VOR CHECK | Remaining: 3d']);
  });

  test('reads a list and a form inside a frame', async () => {
    const { ask } = await rig.open(FRAMED);
    await expect
      .poll(async () => (await ask({ type: 'read', question: 'battery check' })).page.rows)
      .toEqual([expect.stringContaining('BATTERY CHECK')]);
    const { page } = await ask({ type: 'read' });
    expect(page.fields.map((f: Reply) => f.label)).toEqual(['Corrective action']);
  });

  test('copes with a 2,000-row due list', async () => {
    const rows = Array.from(
      { length: 2000 },
      (_, i) => `<tr><td>${300000 + i}</td><td>INSPECTION ${i}</td><td>${i}d</td></tr>`
    ).join('');
    const { ask } = await rig.open(
      `<p>Tail Number: N650GA</p><table><tr><th>Task</th><th>Description</th><th>Remains</th></tr>${rows}</table>`
    );
    const started = Date.now();
    const { page } = await ask({ type: 'read', question: 'when is 301234 due' });
    expect(page.rows).toEqual([expect.stringContaining('INSPECTION 1234')]);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test('answers quickly from a 2,000-row ExtJS list, where every row is its own table', async () => {
    const rows = Array.from(
      { length: 2000 },
      (_, i) =>
        `<div><table><tr><td>${300000 + i}</td><td>INSPECTION ${i}</td><td>${i}d</td></tr></table></div>`
    ).join('');
    const { ask } = await rig.open(EXTJS.replace('<div id="rows">', `<div id="rows">${rows}`));
    const started = Date.now();
    const { page } = await ask({ type: 'read', question: 'when is 301234 due' });
    expect(page.rows).toEqual([expect.stringContaining('ATA Code: 301234')]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  test('answers quickly from 2,000 rows under split headings and in a grid with no tables', async () => {
    const cells = (i: number) => [`${300000 + i}`, `INSPECTION ${i}`, `${i}d`, 'J Smith'];
    const long = (row: (cells: string[]) => string) =>
      Array.from({ length: 2000 }, (_, i) => row(cells(i))).join('');
    const split = SPLIT_HEADER.replace(
      '<tbody>',
      `<tbody>${long((c) => `<tr>${c.map((t) => `<td>${t}</td>`).join('')}</tr>`)}`
    );
    const grid = DIV_GRID.replace(
      /<\/div>$/,
      `${long((c) => `<div role="row">${c.map((t) => `<div role="gridcell">${t}</div>`).join('')}</div>`)}</div>`
    );
    for (const [html, row] of [
      [split, 'Item: 301234 | Description: INSPECTION 1234 | Remaining: 1234d'],
      [grid, 'Task: 301234 | Description: INSPECTION 1234 | Remaining: 1234d'],
    ]) {
      const { ask } = await rig.open(html);
      const started = Date.now();
      const { page } = await ask({ type: 'read', question: 'when is 301234 due' });
      expect(page.rows).toEqual([row]);
      expect(Date.now() - started).toBeLessThan(1000);
    }
  });
});

test.describe('looking things up', () => {
  test('searches with Go and reads the new row without pressing Save', async () => {
    const { ask, cmp } = await rig.open(EXTJS);
    const reply = await ask({ type: 'look', kind: 'search', term: 'ELT' });
    expect(reply.page.rows).toEqual([expect.stringContaining('ELT BATTERY REPLACEMENT')]);
    expect(reply.page.changed).toBe(true);
    expect(await cmp.evaluate(() => (window as Reply).saved)).toBeUndefined();
  });

  test('searches a list that filters as you type, with no button', async () => {
    const { ask } = await rig.open(`<p>Tail Number: N650GA</p><input type="search" id="q">
      <table><tr><th>Task</th><th>Remains</th></tr><tbody id="b"><tr><td>VOR CHECK</td><td>3d</td></tr></tbody></table>
      <script>q.oninput=()=>{b.innerHTML='<tr><td>ELT BATTERY</td><td>88d</td></tr>'}</script>`);
    const reply = await ask({ type: 'look', kind: 'search', term: 'ELT' });
    expect(reply.page.rows).toEqual(['Task: ELT BATTERY | Remains: 88d']);
  });

  const LIST = (go: string) => `<p>Tail Number: N650GA</p>
    <input type="search" id="q"><a role="button" onclick="${go}">Go</a>
    <table><tr><th>Task</th><th>Remains</th></tr><tbody id="b">
    <tr><td>VOR CHECK</td><td>3d</td></tr><tr><td>ELT BATTERY</td><td>88d</td></tr></tbody></table>`;

  test('does not wait long when the search draws the same rows again', async () => {
    const { ask } = await rig.open(LIST(`setTimeout(() => { b.innerHTML = b.innerHTML }, 300)`));
    const started = Date.now();
    const reply = await ask({ type: 'look', kind: 'search', term: 'VOR' });
    expect(reply.page.rows).toEqual(['Task: VOR CHECK | Remains: 3d']);
    expect(reply.page.changed).toBe(true);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test('does not wait long when the search only takes the other rows away', async () => {
    const { ask } = await rig.open(LIST(`b.rows[1].remove()`));
    const started = Date.now();
    const reply = await ask({ type: 'look', kind: 'search', term: 'VOR' });
    expect(reply.page.rows).toEqual(['Task: VOR CHECK | Remains: 3d']);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test('waits for a slow page whose rows have not been drawn again yet', async () => {
    const { ask } = await rig.open(
      LIST(`setTimeout(() => { b.innerHTML = '<tr><td>VOR CHECK</td><td>41d</td></tr>' }, 4000)`)
    );
    const reply = await ask({ type: 'look', kind: 'search', term: 'VOR' });
    expect(reply.page.rows).toEqual(['Task: VOR CHECK | Remains: 41d']);
  });

  test('sends a plain search form that has no button', async () => {
    const { ask, cmp } = await rig.open(
      `<p>Tail Number: N650GA</p><form action="/record"><input name="q" placeholder="Search work orders"></form>`
    );
    await ask({ type: 'look', kind: 'search', term: 'ELT' });
    expect(new URL(cmp.url()).searchParams.get('q')).toBe('ELT');
  });

  test('will not move a page with an open entry form', async () => {
    const { ask } = await rig.open(`${EXTJS}<textarea>half written</textarea>`);
    expect(await ask({ type: 'look', kind: 'search', term: 'ELT' })).toEqual({
      ok: false,
      error: 'editing',
    });
  });
});

test.describe('filling in a squawk', () => {
  test('fills every kind of field, tells the page, and never saves', async () => {
    const { ask, cmp } = await rig.open(SQUAWK_FORM);
    const { page } = await ask({ type: 'read', forFilling: true });
    const reply = await ask(
      fill(page, {
        Discrepancy: 'L/H MLG TIRE WORN',
        'Date found': '2026-12-17',
        'Aircraft hours': '4530.1',
        'ATA chapter': '32',
      })
    );
    expect(reply.results.map((r: Reply) => r.ok)).toEqual([true, true, true, true]);
    expect(await cmp.inputValue('#disc')).toBe('L/H MLG TIRE WORN');
    expect(await cmp.inputValue('#ata')).toBe('32');
    expect(await cmp.evaluate(() => (window as Reply).saved)).toBeUndefined();
  });

  test('a value the page refuses leaves what was there', async () => {
    const { ask, cmp } = await rig.open(SQUAWK_FORM);
    const { page } = await ask({ type: 'read', forFilling: true });
    const reply = await ask(
      fill(page, {
        'Date found': '12/17/2026',
        'Aircraft hours': 'about 4530',
        'ATA chapter': '99',
      })
    );
    expect(reply.results.map((r: Reply) => r.ok)).toEqual([false, false, false]);
    expect(await cmp.inputValue('#date')).toBe('2026-12-01');
    expect(await cmp.inputValue('#hours')).toBe('4522.2');
    expect(await cmp.inputValue('#ata')).toBe('');
  });

  test('puts back what was there when the page itself clears the value', async () => {
    const { ask, cmp } = await rig.open(
      `<p>Tail Number: N650GA</p><label>Station <input id="s" value="120" oninput="if (/[^0-9]/.test(this.value)) this.value=''"></label>`
    );
    const { page } = await ask({ type: 'read', forFilling: true });
    const reply = await ask(fill(page, { Station: 'FS 130' }));
    expect(reply.results[0].ok).toBe(false);
    expect(await cmp.inputValue('#s')).toBe('120');
  });

  test('refuses another aircraft, and asks when the page shows two', async () => {
    let side = await rig.open(SQUAWK_FORM.replace('N650GA', 'N9876'));
    let { page } = await side.ask({ type: 'read', forFilling: true });
    expect((await side.ask(fill(page, { Discrepancy: 'x' }))).error).toBe('tail-missing');
    side = await rig.open(SQUAWK_FORM.replace('Tail Number: N650GA', 'N650GA and N9876'));
    ({ page } = await side.ask({ type: 'read', forFilling: true }));
    expect(await side.ask(fill(page, { Discrepancy: 'x' }))).toMatchObject({
      error: 'other-tails',
      tails: ['N9876'],
    });
  });

  const RICH = `<p>Tail Number: N650GA</p><p id="l">Corrective action</p>
    <div id="rich" contenteditable="true" aria-labelledby="l"><b>Old</b> text</div>
    <p id="m">Signature</p><div contenteditable="true" aria-labelledby="m"></div>`;

  test('fills a text box that has formatting buttons, and tells its editor', async () => {
    const { ask, cmp } = await rig.open(RICH);
    const heard = cmp.evaluate(
      () =>
        new Promise((done) =>
          document
            .getElementById('rich')!
            .addEventListener('input', (e) => done((e as InputEvent).inputType), { once: true })
        )
    );
    const { page } = await ask({ type: 'read', forFilling: true });
    expect(page.fields).toEqual([expect.objectContaining({ type: 'textarea', value: 'Old text' })]);
    const reply = await ask(fill(page, { Corrective: 'REPLACED TIRE.\nLEAK CHECK GOOD.' }));
    expect(reply.results[0]).toMatchObject({ ok: true });
    expect(await cmp.innerText('#rich')).toMatch(/^REPLACED TIRE\.\s+LEAK CHECK GOOD\.$/);
    expect(await heard).toBe('insertText');
  });

  test('puts back a formatted text box that refuses the value', async () => {
    const { ask, cmp } = await rig.open(
      `${RICH}<script>rich.oninput = () => setTimeout(() => { rich.innerHTML = '<b>Old</b> text' }, 50)</script>`
    );
    const { page } = await ask({ type: 'read', forFilling: true });
    expect((await ask(fill(page, { Corrective: 'NEW' }))).results[0].ok).toBe(false);
    expect(await cmp.innerHTML('#rich')).toBe('<b>Old</b> text');
  });

  test('reads tick boxes but never offers them', async () => {
    const { ask } = await rig.open(`<p>Tail Number: N650GA</p>
      <label><input type="checkbox" checked> Parts on order</label>
      <label><input type="checkbox"> Inspected</label><input type="checkbox">`);
    const { page } = await ask({ type: 'read', forFilling: true });
    expect(page.fields).toEqual([]);
    expect(page.details).toEqual([{ label: 'Parts on order', value: 'Yes' }]);
  });

  const SIGNING = [
    'Mechanic',
    'Mechanic Name',
    'A&P Number',
    'A&P #',
    'IA Number',
    'Repairman',
    'Employee ID',
    'Authorized By',
    'Released By',
    'Verified By',
    'Checked By',
    'Completion Date',
    'Date Completed',
    'Completed',
    'Signoff',
    'eSignature',
    'RII Buy Back',
    'User ID',
    'Work Accomplished By',
  ];
  test('never offers fields that sign or close', async () => {
    const { ask } = await rig.open(
      SIGNING.map((l) => `<label>${l.replace('&', '&amp;')} <input></label>`).join('')
    );
    const { page } = await ask({ type: 'read', forFilling: true });
    expect(page.fields.map((f: Reply) => f.label)).toEqual([]);
  });

  test('still offers the ordinary fields of a work order', async () => {
    const labels = [
      'Discrepancy',
      'Corrective Action',
      'Work Accomplished',
      'Part Number Removed',
      'Serial Number Installed',
      'Position',
      'Station',
      'ATA',
      'Aircraft Hours',
      'Landings',
      'Labor Hours',
      'Tooling',
      'Reference',
      'Mechanical Condition',
    ];
    const { ask } = await rig.open(labels.map((l) => `<label>${l} <input></label>`).join(''));
    const { page } = await ask({ type: 'read', forFilling: true });
    expect(page.fields.map((f: Reply) => f.label)).toEqual(labels);
  });
});

test('only the side window may ask', async () => {
  const { cmp, ask } = await rig.open(SQUAWK_FORM);
  expect((await ask({ type: 'read' })).ok).toBe(true);
  // The maintenance page itself is not given a way to reach the extension.
  expect(await cmp.evaluate(() => typeof (window as Reply).chrome?.runtime?.sendMessage)).toBe(
    'undefined'
  );
});

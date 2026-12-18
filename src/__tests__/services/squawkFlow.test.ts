import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ reply: '', sent: '' }));
vi.mock('../../services/claudeProxy', () => ({
  createClaudeMessage: async (body: { messages: Array<{ content: string }> }) => {
    mocks.sent = body.messages[0].content;
    return { content: [{ type: 'text', text: mocks.reply }], stop_reason: 'end_turn' };
  },
}));

import {
  coerceChecks,
  draftWriteUp,
  fillPlan,
  fingerprint,
  notRecorded,
  placeTexts,
  recordText,
  suggestChecks,
  type Flow,
  type FlowSquawk,
} from '../../services/squawkFlow';

const squawk: FlowSquawk = {
  description: 'L/H MLG brake leaking hydraulic fluid',
  ataChapter: '32',
  aircraft: { tailNumber: 'N123AB', make: 'Cessna', model: '560' },
};
const check = (text: string, more = {}) => ({
  id: text,
  text,
  refs: [],
  done: false,
  result: '',
  ...more,
});
const flow: Flow = {
  checks: [
    check('Look at the brake line fitting', { done: true, result: 'wet' }),
    check('Inspect the wheel speed sensor'),
  ],
  found: 'O-ring cut at inlet fitting',
  done: 'Replaced o-ring, torqued fitting to 45 in-lb, leak check good',
  parts: [
    { id: 'p', description: 'O-ring', partNumber: 'MS28775-012', serialOff: '', serialOn: '' },
  ],
  dataUsed: 'AMM 32-40-00 rev 12',
  outcome: 'fixed',
};

beforeEach(() => {
  mocks.reply = '';
});

describe('recordText', () => {
  it('holds what was done and leaves out what was only suggested', () => {
    const record = recordText(squawk, flow);
    expect(record).toContain('Look at the brake line fitting Result: wet');
    expect(record).toContain('P/N MS28775-012');
    expect(record).not.toContain('wheel speed sensor');
  });

  it('mentions a deferral only when that is how it ended', () => {
    const deferral = { item: '32-41-01', category: 'C', expires: '2026-12-27' };
    expect(recordText(squawk, { ...flow, deferral })).not.toContain('32-41-01');
    expect(recordText(squawk, { outcome: 'deferred', deferral })).toContain(
      'Deferred under: 32-41-01'
    );
  });

  it('gives a different fingerprint once the notes change', () => {
    const before = fingerprint(recordText(squawk, flow));
    expect(fingerprint(recordText(squawk, { ...flow }))).toBe(before);
    expect(fingerprint(recordText(squawk, { ...flow, found: 'Cracked fitting' }))).not.toBe(before);
  });
});

describe('notRecorded', () => {
  const record = recordText(squawk, flow);

  it('passes a write-up that only says what was recorded', () => {
    expect(
      notRecorded(
        'Found o-ring cut at inlet fitting. Replaced o-ring P/N MS28775-012, torqued fitting to 45 in-lbs IAW AMM 32-40-00 Rev 12. Leak check good.',
        record
      )
    ).toEqual([]);
  });

  it.each([
    ['a changed figure', 'Torqued fitting to 54 in-lb.', '54 in-lb'],
    ['a changed unit', 'Torqued fitting to 45 ft-lb.', '45 ft-lb'],
    ['a wrong part number', 'Replaced o-ring P/N MS28775-013.', 'MS28775-013'],
    ['a wrong manual task', 'IAW AMM 32-41-00.', '32-41-00'],
    ['a release statement', 'Aircraft returned to service.', 'returned to service'],
    ['an approval', 'Aircraft is airworthy.', 'airworthy'],
  ])('points out %s', (_name, text, expected) => {
    expect(notRecorded(text, record)).toContain(expected);
  });

  it('points out work nobody recorded', () => {
    const bare = recordText(squawk, { done: 'Replaced o-ring' });
    expect(
      notRecorded('Replaced o-ring, torqued and safety wired. Leak checked IAW the AMM.', bare)
    ).toEqual(expect.arrayContaining(['torqued', 'safety wired', 'Leak checked', 'IAW']));
  });

  it('does not let an unchecked suggestion count as an inspection', () => {
    expect(notRecorded('Inspected wheel speed sensor.', record)).toContain('Inspected');
  });

  it('does not take "unserviceable" as a record of serviceable', () => {
    expect(notRecorded('Unit serviceable.', 'Found: unit unserviceable')).toContain('serviceable');
  });
});

describe('suggested checks', () => {
  const passages = [
    { documentId: 'd1', docName: 'Brake CMM', text: 'Torque the inlet fitting to 45 in-lb.' },
  ];
  const run = (checks: unknown) =>
    coerceChecks({ checks }, passages, 'Squawk: P/N 123-456 leaking');

  it('keeps a figure only with the passage that gives it', () => {
    const { checks, left } = run([
      { text: 'Check the fitting is torqued to 45 in-lb [S1]', refs: ['S1'] },
      { text: 'Check the fitting is torqued to 60 in-lb', refs: ['S1'] },
      { text: 'Check the fitting is torqued to 45 in-lb', refs: [] },
      { text: 'See task 32-40-00-400', refs: [] },
      { text: 'Look for a cut o-ring', refs: ['S9'] },
    ]);
    expect(checks.map((c) => c.text)).toEqual([
      'Check the fitting is torqued to 45 in-lb',
      'Look for a cut o-ring',
    ]);
    expect(checks[0].refs).toEqual([{ docName: 'Brake CMM', excerpt: passages[0].text }]);
    // A source that was never given is dropped, not shown.
    expect(checks[1].refs).toEqual([]);
    expect(left).toBe(3);
  });

  it('may repeat a part number from the squawk itself', () => {
    expect(run([{ text: 'Check P/N 123-456 is the right part', refs: [] }]).checks).toHaveLength(1);
  });

  it('tells the AI what was already checked, and fails clearly on nothing usable', async () => {
    mocks.reply = '{"checks":[]}';
    await expect(
      suggestChecks({ squawk, passages: [], past: [], done: [flow.checks![0]] })
    ).rejects.toThrow(/No usable suggestions/);
    expect(mocks.sent).toContain('Look at the brake line fitting Result: wet');
  });

  it('says which fix was on another aircraft, and does not trust its figures here', async () => {
    const past = { id: 'a', date: '2026-11-02', problem: 'Leak', fix: 'Torqued fitting to 45 in-lb' };
    mocks.reply = JSON.stringify({ checks: [{ text: 'Torque the fitting to 45 in-lb', refs: [] }] });
    const ask = (otherAircraft?: string) =>
      suggestChecks({ squawk, passages: [], past: [{ ...past, otherAircraft }], done: [] });
    expect((await ask()).checks).toHaveLength(1);
    await expect(ask('N2')).rejects.toThrow(/No usable suggestions/);
    expect(mocks.sent).toContain('On N2, another aircraft');
  });
});

describe('placeTexts', () => {
  const { texts } = fillPlan({ discrepancy: 'Leak', correctiveAction: 'Found cut.\nReplaced.' });
  const entry = (value: string, type = 'textarea') => ({
    field: { ref: value + type, label: '', type, value: '' },
    value,
    replaces: false,
  });
  const place = (...entries: ReturnType<typeof entry>[]) =>
    placeTexts(entries, texts).map((e) => e.value);

  it('enters the write-up word for word, once, and nothing AI worded itself', () => {
    expect(
      place(
        entry('[[CORRECTIVE_ACTION]]'),
        entry('Replaced the seal.'),
        entry('[[CORRECTIVE_ACTION]] and more'),
        entry('[[CORRECTIVE_ACTION]]', 'text'),
        entry('[[DISCREPANCY]]')
      )
    ).toEqual(['Found cut.\nReplaced.', 'Leak']);
  });

  it('puts it on one line for a one-line field', () => {
    expect(place(entry('[[CORRECTIVE_ACTION]]', 'text'))).toEqual(['Found cut. Replaced.']);
  });
});

describe('draftWriteUp', () => {
  it('sends only the record, never an unchecked suggestion', async () => {
    mocks.reply = JSON.stringify({
      discrepancy: 'L/H MLG brake leaking.',
      correctiveAction: 'Replaced o-ring.',
      missing: ['Serial number?', 7],
    });
    const writeUp = await draftWriteUp(squawk, flow);
    expect(mocks.sent).toBe(`RECORD\n${recordText(squawk, flow)}`);
    expect(mocks.sent).not.toContain('wheel speed sensor');
    expect(writeUp.missing).toEqual(['Serial number?']);
  });

  it('refuses an empty or unreadable answer', async () => {
    mocks.reply = 'Sorry, no.';
    await expect(draftWriteUp(squawk, flow)).rejects.toThrow(/could not be read/);
    mocks.reply = '{"discrepancy":"x","correctiveAction":" "}';
    await expect(draftWriteUp(squawk, flow)).rejects.toThrow(/came back empty/);
  });
});

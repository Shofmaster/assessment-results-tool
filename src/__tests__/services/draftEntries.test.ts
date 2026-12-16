import { describe, expect, it } from 'vitest';
import { coerceDraft } from '../../services/cmp/draftEntries';

const fields = [
  { ref: '0:0', label: 'Discrepancy', type: 'textarea', value: '' },
  { ref: '0:1', label: 'ATA', type: 'select', value: '', options: [{ value: '29', label: '29 Hydraulic' }] },
  { ref: '0:2', label: 'Remarks', type: 'text', value: 'Old note' },
];
const draft = (entries: unknown) => coerceDraft(JSON.stringify({ entries, note: 'n' }), fields);

describe('coerceDraft', () => {
  it('keeps only known fields, listed options and real changes', () => {
    const result = draft([
      { ref: '0:0', value: 'HYD PRESS LOW' },
      { ref: '0:0', value: 'second try' },
      { ref: '0:1', value: '32' },
      { ref: '9:9', value: 'x' },
      { ref: '0:2', value: 'Old note' },
      null,
    ]);
    expect(result?.entries.map((e) => [e.field.ref, e.value])).toEqual([['0:0', 'HYD PRESS LOW']]);
  });

  it('flags values that would replace something', () => {
    expect(draft([{ ref: '0:2', value: 'New' }])?.entries[0].replaces).toBe(true);
    expect(draft([{ ref: '0:1', value: '29' }])?.entries[0].replaces).toBe(false);
  });

  it('rejects text that is not JSON', () => {
    expect(coerceDraft('Sorry, no.', fields)).toBeNull();
    expect(coerceDraft('{broken', fields)).toBeNull();
  });
});

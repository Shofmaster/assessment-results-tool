import { describe, expect, it } from 'vitest';
import { coerceSquawks } from '../../services/cmp/squawkList';

const parse = (squawks: unknown) => coerceSquawks(JSON.stringify({ squawks }));

describe('coerceSquawks', () => {
  it('keeps order, tidies fields and drops empty entries', () => {
    expect(
      parse([
        {
          text: ' L/H TIRE WORN ',
          ata: '32-40',
          suggestion: 'Check wear, then replace.',
          question: 'Main or nose?',
        },
        { text: '' },
        null,
        { text: 'READING LT INOP', ata: 'cabin' },
      ])
    ).toEqual([
      {
        text: 'L/H TIRE WORN',
        tail: '',
        ata: '32',
        suggestion: 'Check wear, then replace.',
        question: 'Main or nose?',
      },
      { text: 'READING LT INOP', tail: '', ata: '', suggestion: '', question: '' },
    ]);
  });

  it('drops a suggestion that names a figure or product, but keeps the squawk', () => {
    const result = parse([
      { text: 'LOOSE BOLT', suggestion: 'Torque it to 45 in-lb.' },
      { text: 'DRY HINGE', suggestion: 'Apply Aeroshell 22.' },
    ]);
    expect(result?.map((s) => [s.text, s.suggestion])).toEqual([
      ['LOOSE BOLT', ''],
      ['DRY HINGE', ''],
    ]);
  });

  it('rejects replies that are not the list', () => {
    expect(coerceSquawks('Sorry')).toBeNull();
    expect(coerceSquawks('{"a":1}')).toBeNull();
  });
});

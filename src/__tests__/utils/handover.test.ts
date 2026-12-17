import { expect, it } from 'vitest';
import { handoverText } from '../../utils/handover';

it('reads in the order the next shift needs', () => {
  const line = { tailNumber: 'N1', detail: '' };
  const text = handoverText({
    author: 'Sam',
    createdAt: '2026-12-17T22:00:00Z',
    note: 'O-rings land at 9.',
    lines: [
      { ...line, squawkId: 'a', kind: 'finished', text: 'Seat', detail: 'Fixed' },
      { ...line, squawkId: 'b', kind: 'started', text: 'HYD leak' },
    ],
  });
  expect(text).toMatch(
    /^Shift handover from Sam, .*\n\nO-rings land at 9\.\n\nStill in work:\n- N1: HYD leak\n\nFinished:\n- N1: Seat \(Fixed\)$/
  );
});

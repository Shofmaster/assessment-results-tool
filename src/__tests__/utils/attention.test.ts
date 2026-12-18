import { describe, expect, it } from 'vitest';
import { attentionList } from '../../utils/attention';

const now = new Date(2026, 11, 17, 12);
const avianis = {
  configured: true,
  lastSyncError: null,
  lastSyncedAt: now.getTime() - 3_600_000,
  autoSyncProjectId: 'p',
};
const plane = (tailNumber: string, newest: string) => ({
  _id: tailNumber,
  tailNumber,
  due: [{ provider: 'camp', newest }],
});

describe('what needs attention', () => {
  it('is nothing when all is current', () => {
    expect(
      attentionList(
        { avianis, records: [plane('N1', '2026-12-12')], mismatches: [], toClose: [] },
        now
      )
    ).toEqual([]);
    expect(attentionList({}, now)).toEqual([]);
  });

  it('puts wrong figures first, then missing ones, then old ones', () => {
    const list = attentionList(
      {
        avianis: { ...avianis, lastSyncError: 'Login refused.' },
        records: [plane('N1', '2026-12-05')],
        mismatches: [
          {
            aircraftId: 'a',
            tailNumber: 'N1',
            provider: 'camp',
            trackerHours: 2,
            aerogapHours: 1,
            note: 'CAMP worked from 2.0 hr; Avianis has 1.0 hr.',
          },
        ],
        toClose: [{ _id: 's1', tailNumber: 'N1', description: 'HYD LEAK', status: 'open' }],
      },
      now
    );
    expect(list.map((i) => i.to)).toEqual([
      '/records',
      '/settings#integrations',
      '/squawk/s1',
      '/records',
    ]);
    expect(list[1].text).toContain('Login refused.');
    expect(list[2].text).toBe('N1: “HYD LEAK” is finished here but still open in Avianis.');
    expect(list[3].text).toBe('N1: CAMP due list last checked 12 days ago.');
  });

  it('notices automatic sync that has stopped, but not a manual one left alone', () => {
    const lastSyncedAt = now.getTime() - 14 * 3_600_000;
    expect(attentionList({ avianis: { ...avianis, lastSyncedAt } }, now)).toHaveLength(1);
    expect(
      attentionList({ avianis: { ...avianis, lastSyncedAt, autoSyncProjectId: null } }, now)
    ).toEqual([]);
  });

  it('asks about a part on the day it is expected, not before', () => {
    const part = (expected: string) => ({ _id: 's', tailNumber: 'N1', on: 'O-ring kit', expected });
    const text = (expected: string) => attentionList({ waiting: [part(expected)] }, now).map((i) => i.text);
    expect(text('2026-12-17')).toEqual(['N1: O-ring kit is expected today.']);
    expect(text('2026-12-15')).toEqual(['N1: O-ring kit was expected Dec 15, 2026.']);
    expect([text('2026-12-18'), text('')]).toEqual([[], []]);
  });

  it('names people whose training has lapsed or soon will, and sums up a long list', () => {
    const item = (person: string, dueDate: string) => ({ _id: person + dueDate, person, requirement: 'Fuel cell entry', dueDate });
    const text = (...people: ReturnType<typeof item>[]) => attentionList({ people }, now).map((i) => i.text);
    expect(
      text(item('Pat', '2027-01-16'), item('Sam', '2026-12-16'), item('Lee', '2026-12-17'), item('Kim', '2027-01-17'))
    ).toEqual([
      'Sam: Fuel cell entry was due Dec 16, 2026.',
      'Pat: Fuel cell entry is due Jan 16, 2027.',
      'Lee: Fuel cell entry is due today.',
    ]);
    const late = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => item('Sam', d));
    expect(text(...late)).toEqual(['4 training or authorization items for 1 person are past due.']);
  });

  it('sums up a fleet of old lists in one line', () => {
    const records = ['N1', 'N2', 'N3', 'N4'].map((t) => plane(t, '2026-11-01'));
    expect(attentionList({ records }, now).map((i) => i.text)).toEqual([
      'Due lists for 4 aircraft have not been checked for over a week.',
    ]);
  });
});

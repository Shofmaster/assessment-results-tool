import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CmpPage } from '../../services/cmp/bridge';

const mocks = vi.hoisted(() => ({
  page: {} as Record<string, unknown>,
  ask: null as null | ((question: string, earlier: string) => Promise<unknown>),
}));
const aircraft = { _id: 'a1', tailNumber: 'N12AB' };

vi.mock('../../services/cmp/bridge', async (original) => ({
  ...(await original<object>()),
  readCmpPage: async () => ({ ok: true, page: mocks.page }),
}));
vi.mock('../../components/scan/useJob', () => ({
  useJob: () => ({
    fleet: [aircraft],
    aircraft,
    facts: { suggestedQuestions: [] },
    quickQuestions: [],
    askScope: { documentIds: [] },
    observation: '',
    applyReading: () => {},
    clearFacts: () => {},
  }),
}));
vi.mock('../../components/scan/JobAircraft', () => ({
  AircraftSelect: () => null,
  ManualsInUse: () => null,
  PendingAircraft: () => null,
}));
vi.mock('../../components/ask/AskPanel', () => ({
  default: (props: { readOpenPage: typeof mocks.ask; intro: React.ReactNode }) => {
    mocks.ask = props.readOpenPage;
    return <>{props.intro}</>;
  },
}));
vi.mock('../../components/cmp/FillIn', () => ({ default: () => null }));
vi.mock('../../components/cmp/SavePageRecords', () => ({ default: () => null }));
vi.mock('../../components/cmp/SquawkGuide', () => ({ default: () => null }));
vi.mock('../../components/cmp/SquawkList', () => ({ default: () => null }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'dark' }) }));
vi.mock('../../hooks/useIdleLogout', () => ({ recordActivity: () => {} }));
vi.mock('../../hooks/useConvexData', () => ({ useIsFeatureEnabled: () => true }));
vi.mock('../../store/appStore', () => ({
  useAppStore: (pick: (s: object) => unknown) => pick({ activeProjectId: 'p1' }),
}));

import SideWindow from '../../components/cmp/SideWindow';

const blank: CmpPage = {
  snapshotId: '',
  title: 'CMP User Home',
  host: 'cmp.example.com',
  aircraft: { tail: 'N12AB', serial: '' },
  selection: '',
  fields: [],
};

describe('SideWindow on a page with lists but no form', () => {
  beforeEach(() => {
    mocks.ask = null;
  });

  it('says to reload an old extension, and does not answer without the lists', async () => {
    mocks.page = { ...blank };
    render(<SideWindow />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/older AeroGap extension/);
    await expect(mocks.ask?.('when is task 282653 due', '')).rejects.toThrow(
      /chrome:\/\/extensions/
    );
  });

  it('passes the rows on from a current one, without asking for a highlight', async () => {
    mocks.page = {
      ...blank,
      rows: ['[Due List] ATA Code: 282653 | Remains: 119.8 HRS'],
      rowsTotal: 1,
    };
    render(<SideWindow />);
    await screen.findByText('CMP User Home');
    expect(screen.queryByRole('alert')).toBeNull();
    const read = await act(() => mocks.ask!('when is task 282653 due', ''));
    expect(read).toMatchObject({ text: expect.stringContaining('119.8 HRS') });
  });
});

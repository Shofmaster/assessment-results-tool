import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ search: vi.fn(), claude: vi.fn(), stream: vi.fn() }));
vi.mock('convex/react', async (original) => ({
  ...(await original<object>()),
  useConvex: () => ({}),
}));
vi.mock('react-router', async (original) => ({
  ...(await original<object>()),
  useNavigate: () => () => {},
}));
vi.mock('../../services/claudeProxy', async (original) => ({
  ...(await original<object>()),
  createClaudeMessage: mocks.claude,
  createClaudeMessageStream: mocks.stream,
}));
vi.mock('../../services/driveSearchIntegration', () => ({ searchProjectDocuments: mocks.search }));
vi.mock('../../hooks/useConvexData', async (original) => ({
  ...(await original<object>()),
  useIsAskRerankEnabled: () => false,
}));

import AskPanel from '../../components/ask/AskPanel';

const IPC_TEXT = 'FIG 3 ITEM 20 PUMP ASSY 1159SCP400-1';
const chunk = (documentId: string, text: string) => ({
  documentId,
  chunkId: documentId,
  docName: documentId,
  text,
  chunkIndex: 0,
  totalChunks: 1,
  startChar: 0,
  endChar: text.length,
});

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  mocks.search.mockReset();
  mocks.claude.mockReset();
  mocks.stream.mockReset();
  mocks.stream.mockResolvedValue({ content: [{ type: 'text', text: 'Check the pump.' }] });
});

const open = () =>
  render(
    <AskPanel
      projectId="p1"
      isDarkMode
      docked
      placeholder="Ask"
      observation="Reported problem: Cabin light inop"
      quickQuestions={[{ text: 'What first?', fullAnswer: true }]}
      scope={{
        tailNumber: 'N1AB',
        strictDocuments: true,
        documentIds: ['mm', 'ipc'],
        partsDocumentIds: ['ipc'],
      }}
      readOpenPage={async () => ({
        title: 'Discrepancy',
        text: 'Description: Left hydraulic pump leaking',
        searchText: 'Left hydraulic pump leaking',
      })}
    />
  );

it('searches for the record open now, and works from the passages it finds', async () => {
  mocks.search.mockImplementation(async (_: unknown, a: { documentIds: string[] }) => ({
    chunks: a.documentIds.map((id) => chunk(id, id === 'ipc' ? IPC_TEXT : 'Inspect the pump seal.')),
    documents: [],
  }));
  open();
  fireEvent.change(screen.getByPlaceholderText('Ask'), { target: { value: 'What do I check?' } });
  fireEvent.submit(screen.getByPlaceholderText('Ask').closest('form')!);
  await waitFor(() => expect(mocks.stream).toHaveBeenCalled());
  expect(mocks.search).toHaveBeenCalledTimes(2);
  for (const [, args] of mocks.search.mock.calls) {
    expect(args.query).toContain('Left hydraulic pump leaking');
    expect(args.query).not.toContain('Cabin light');
  }
  const { system } = mocks.stream.mock.calls[0][0];
  expect(system).toContain(IPC_TEXT);
  expect(system).not.toContain('You have not seen that manual');
});

it('still says it has not seen the manual when nothing matched', async () => {
  mocks.search.mockResolvedValue({ chunks: [], documents: [] });
  open();
  fireEvent.change(screen.getByPlaceholderText('Ask'), { target: { value: 'What do I check?' } });
  fireEvent.submit(screen.getByPlaceholderText('Ask').closest('form')!);
  await waitFor(() => expect(mocks.stream).toHaveBeenCalled());
  expect(mocks.stream.mock.calls[0][0].system).toContain('You have not seen that manual');
});

it('shows only part numbers that the manual pages show', async () => {
  mocks.search.mockImplementation(async (_: unknown, a: { documentIds: string[] }) => ({
    chunks: a.documentIds.map((id) => chunk(id, id === 'ipc' ? IPC_TEXT : 'Inspect the pump seal.')),
    documents: [],
  }));
  const partsNeeded = [
    { partNumber: '1159SCP400-1', description: 'Pump' },
    { partNumber: '1159SCP400', description: 'Pump, other dash' },
    { partNumber: '99-MADEUP-7', description: 'Seal' },
  ];
  mocks.claude.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ summary: 'Pump leak', partsNeeded }) }],
  });
  open();
  fireEvent.click(screen.getByText('What first?'));
  expect(await screen.findByText('1159SCP400-1')).toBeTruthy();
  expect(screen.queryByText('1159SCP400')).toBeNull();
  expect(screen.queryByText('99-MADEUP-7')).toBeNull();
  expect(screen.getAllByText(/look it up in the IPC/)).toHaveLength(2);
});

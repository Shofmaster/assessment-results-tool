import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DueListImportModal from '../../components/dashboard/DueListImportModal';
import { GlassModal } from '../../components/ui';

const replaceForProvider = vi.fn(async () => ({ inserted: 1 }));
vi.mock('convex/react', () => ({ useMutation: () => replaceForProvider }));

/** A blurred card becomes the frame for anything "fixed" inside it, hiding a dialog's buttons. */
describe('dialogs opened from a card', () => {
  it('sit at the top of the page, not inside the card', () => {
    const { container } = render(
      <>
        <GlassModal open title="One" onClose={() => {}}>
          text
        </GlassModal>
        <DueListImportModal projectId="p" aircraft={[]} isDarkMode onClose={() => {}} onImported={() => {}} />
      </>
    );
    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(2);
    for (const dialog of dialogs) expect(container.contains(dialog)).toBe(false);
  });

  it('says which values of a due list will be left blank, then imports the rest', async () => {
    const onImported = vi.fn();
    render(
      <DueListImportModal
        projectId="p"
        aircraft={[{ _id: 'a1', tailNumber: 'N-650GA' }]}
        isDarkMode
        onClose={() => {}}
        onImported={onImported}
      />
    );
    const csv = 'Tail,Task,Due Date,Due Hours\nN650GA,VOR CHECK,25/13/2026,"4,642.0 HRS"\n';
    const file = new File([csv], 'due.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => csv });
    fireEvent.change(screen.getByLabelText(/choose a \.csv/i), { target: { files: [file] } });
    expect(await screen.findByText('Row 2: Unrecognized date "25/13/2026" in nextDueDate')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 items' }));
    await vi.waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(replaceForProvider).toHaveBeenCalledWith(
      expect.objectContaining({ items: [expect.objectContaining({ nextDueHours: 4642, nextDueDate: undefined })] })
    );
  });
});

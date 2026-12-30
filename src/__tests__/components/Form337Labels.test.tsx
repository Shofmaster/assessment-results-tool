import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * Form 337 used placeholder text as the only label on every field, so once a
 * field had a value nothing on screen said what it was. These tests pin that
 * each field is reachable by a real label, which is also how screen readers
 * announce it.
 */
const addRecord = vi.fn();
vi.mock('../../hooks/useConvexData', () => ({
  useAddForm337Record: () => addRecord,
  useDefaultClaudeModel: () => 'claude-test',
  useForm337Records: () => [],
  useRemoveForm337Record: () => vi.fn(),
  useUpdateForm337Record: () => vi.fn(),
}));
vi.mock('../../hooks/useLibraryConvexData', () => ({
  useAircraftAssetsForLibrary: () => [],
}));
vi.mock('../../hooks/useFocusViewHeading', () => ({
  useFocusViewHeading: () => undefined,
}));
vi.mock('../../services/form337OfficialPdf', () => ({
  fillOfficialForm337Pdf: vi.fn(),
}));

const Form337 = (await import('../../components/Form337')).default;
const { useAppStore } = await import('../../store/appStore');

describe('Form 337 field labels', () => {
  beforeEach(() => {
    // The form only renders once a project is selected.
    useAppStore.setState({ activeProjectId: 'project-1' } as never);
  });

  it('labels every Item 1, 2, 6 and 7 field', () => {
    render(<Form337 />);
    for (const name of [
      /draft title/i,
      /nationality & registration mark/i,
      /^make$/i,
      /^model$/i,
      /^series$/i,
      /serial number/i,
      /owner name/i,
      /owner address/i,
      /type of work/i,
      /^unit$/i,
      /agency name and address/i,
      /kind of agency/i,
      /^certificate no\./i,
      /date work completed/i,
      /authorized signer name/i,
      /^decision$/i,
      /approver name/i,
      /approver kind/i,
      /certificate \/ designation no\./i,
      /approval date/i,
      /field approval notes/i,
    ]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
  });

  it('labels the work item fields', () => {
    render(<Form337 />);
    for (const name of [
      /location on aircraft/i,
      /description of work performed/i,
      /approved data/i,
      /parts used/i,
      /weight & balance/i,
      /continued airworthiness/i,
    ]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    expect(screen.getByRole('group', { name: /work item 1/i })).toBeInTheDocument();
  });

  it('marks required fields for assistive technology', () => {
    render(<Form337 />);
    expect(screen.getByLabelText(/^serial number/i)).toBeRequired();
    expect(screen.getByLabelText(/^series$/i)).not.toBeRequired();
    // Hints describe the field rather than bloating its name.
    expect(screen.getByLabelText(/owner name/i)).toHaveAccessibleDescription(
      /as shown on the registration certificate/i,
    );
  });

  it('keeps the label once the field has a value', async () => {
    render(<Form337 />);
    const tail = screen.getByLabelText(/nationality & registration mark/i);
    await userEvent.type(tail, 'N12345');
    expect(screen.getByLabelText(/nationality & registration mark/i)).toHaveValue('N12345');
  });

  it('labels the unit identification fields for a non-airframe unit', async () => {
    render(<Form337 />);
    await userEvent.selectOptions(screen.getByLabelText(/^unit$/i), 'powerplant');
    expect(screen.getByLabelText(/engine make/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/unit model/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/unit serial number/i)).toBeInTheDocument();
  });

  it('saves a draft before anything is generated, and holds back the finished form', async () => {
    render(<Form337 />);
    await userEvent.type(screen.getByLabelText(/nationality & registration mark/i), 'N12345');
    await userEvent.clear(screen.getByLabelText(/draft title/i));
    expect(screen.getByRole('checkbox', { name: /ready for review/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /print/i })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /save draft/i }));
    expect(addRecord).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'N12345', status: 'draft' }),
    );
  });
});

import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { GlassModal } from '../../components/ui';

/** A blurred card becomes the frame for anything "fixed" inside it, hiding a dialog's buttons. */
it('a dialog opened from a card sits at the top of the page, not inside the card', () => {
  const { container } = render(
    <GlassModal open title="One" onClose={() => {}}>
      text
    </GlassModal>
  );
  expect(container.contains(screen.getByRole('dialog'))).toBe(false);
});

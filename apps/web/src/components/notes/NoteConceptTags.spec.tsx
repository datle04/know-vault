import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { NoteConceptTags } from './NoteConceptTags';

const mutate = vi.fn();

vi.mock('@/hooks/useNotes', () => ({
  useUpdateNote: () => ({ mutate, isPending: false }),
}));

const renderTags = (concepts: { id: string; name: string; source: string }[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <NoteConceptTags noteId="note-1" concepts={concepts} />
    </NextIntlClientProvider>,
  );

describe('NoteConceptTags', () => {
  beforeEach(() => vi.resetAllMocks());

  it('starts with user tags on and suggestions off', () => {
    renderTags([
      { id: 'c1', name: 'B-tree', source: 'USER_CREATED' },
      { id: 'c2', name: 'Caching', source: 'AI_SUGGESTED' },
    ]);

    expect(screen.getByRole('button', { name: 'B-tree' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Caching' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('sends the kept concepts as the complete set', async () => {
    renderTags([
      { id: 'c1', name: 'B-tree', source: 'USER_CREATED' },
      { id: 'c2', name: 'Caching', source: 'AI_SUGGESTED' },
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Caching' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save concepts' }));

    expect(mutate).toHaveBeenCalledWith(
      { id: 'note-1', conceptIds: ['c1', 'c2'] },
      expect.anything(),
    );
  });

  // Rejection has no button of its own: it is a suggestion left out of the set.
  it('drops an unticked suggestion on save', async () => {
    renderTags([
      { id: 'c1', name: 'B-tree', source: 'USER_CREATED' },
      { id: 'c2', name: 'Caching', source: 'AI_SUGGESTED' },
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Save concepts' }));

    expect(mutate).toHaveBeenCalledWith({ id: 'note-1', conceptIds: ['c1'] }, expect.anything());
  });

  it('offers no save until something changes', () => {
    renderTags([{ id: 'c1', name: 'B-tree', source: 'USER_CREATED' }]);

    expect(screen.queryByRole('button', { name: 'Save concepts' })).toBeNull();
  });

  it('shows the empty state when nothing is tagged', () => {
    renderTags([]);

    expect(screen.getByText('No concepts tagged yet.')).toBeInTheDocument();
  });
});

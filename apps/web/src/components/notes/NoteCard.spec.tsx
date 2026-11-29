import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { NoteCard } from './NoteCard';
import type { Note } from '@/hooks/useNotes';

const update = vi.fn();
const remove = vi.fn();

vi.mock('@/hooks/useNotes', () => ({
  useUpdateNote: () => ({ mutate: update, isPending: false }),
  useDeleteNote: () => ({ mutate: remove, isPending: false }),
}));

vi.mock('./NoteConceptTags', () => ({
  NoteConceptTags: () => null,
}));

const note: Note = {
  id: 'note-1',
  content: 'A thought',
  articleId: null,
  articleTitle: null,
  highlightId: null,
  concepts: [],
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
};

const renderCard = (overrides: Partial<Note> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <NoteCard note={{ ...note, ...overrides }} />
    </NextIntlClientProvider>,
  );

describe('NoteCard', () => {
  beforeEach(() => vi.resetAllMocks());

  it('edits the content without touching the tags', async () => {
    renderCard();

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.clear(screen.getByRole('textbox'));
    await userEvent.type(screen.getByRole('textbox'), 'A better thought');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(update).toHaveBeenCalledWith(
      { id: 'note-1', content: 'A better thought' },
      expect.anything(),
    );
    // conceptIds absent, so PATCH leaves the tag set alone.
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('conceptIds');
  });

  it('discards the draft on cancel', async () => {
    renderCard();

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.type(screen.getByRole('textbox'), ' edited');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('needs two clicks to delete', async () => {
    renderCard();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledWith('note-1', expect.anything());
  });

  // Deleting a note is not deleting its highlight; the copy has to say so.
  it('says the highlight survives when the note is on one', async () => {
    renderCard({ highlightId: 'hl-1', articleId: 'art-1', articleTitle: 'A post' });

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(
      screen.getByText('Delete this note? The highlight stays on the article.'),
    ).toBeInTheDocument();
  });
});

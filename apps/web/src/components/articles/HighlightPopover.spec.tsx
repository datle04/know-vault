import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { HighlightPopover } from './HighlightPopover';
import type { Note } from '@/hooks/useNotes';

const rect = { left: 0, bottom: 0 } as DOMRect;

const note: Note = {
  id: 'note-1',
  content: 'An existing note',
  articleId: 'art-1',
  articleTitle: null,
  highlightId: 'hl-1',
  concepts: [],
  createdAt: '',
  updatedAt: '',
};

const renderPopover = (props: Partial<Parameters<typeof HighlightPopover>[0]> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HighlightPopover
        rect={rect}
        note={null}
        busy={false}
        onSaveNote={vi.fn()}
        onRemoveNote={vi.fn()}
        onDeleteHighlight={vi.fn()}
        onClose={vi.fn()}
        {...props}
      />
    </NextIntlClientProvider>,
  );

describe('HighlightPopover', () => {
  it('prefills the existing note and offers to remove it', () => {
    renderPopover({ note });

    expect(screen.getByRole('textbox')).toHaveValue('An existing note');
    expect(screen.getByRole('button', { name: 'Remove note' })).toBeInTheDocument();
  });

  it('hides the remove button when there is no note', () => {
    renderPopover();

    expect(screen.queryByRole('button', { name: 'Remove note' })).toBeNull();
  });

  it('keeps save disabled until the draft changes', async () => {
    const onSaveNote = vi.fn();
    renderPopover({ onSaveNote });

    const save = screen.getByRole('button', { name: 'Save note' });
    expect(save).toBeDisabled();

    await userEvent.type(screen.getByRole('textbox'), 'A thought');
    await userEvent.click(save);

    expect(onSaveNote).toHaveBeenCalledWith('A thought');
  });

  // Deleting the highlight nulls note.highlightId; it does not delete the note.
  it('says the note survives when confirming a delete', async () => {
    const onDeleteHighlight = vi.fn();
    renderPopover({ note, onDeleteHighlight });

    await userEvent.click(screen.getByRole('button', { name: 'Delete highlight' }));
    expect(screen.getByText(/Your note stays/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDeleteHighlight).toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    renderPopover({ onClose });

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});

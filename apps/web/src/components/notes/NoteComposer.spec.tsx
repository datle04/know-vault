import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { NoteComposer } from './NoteComposer';

const mutate = vi.fn();
let isPending = false;

vi.mock('@/hooks/useNotes', () => ({
  useCreateNote: () => ({ mutate, isPending }),
}));

const renderComposer = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <NoteComposer />
    </NextIntlClientProvider>,
  );

describe('NoteComposer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    isPending = false;
  });

  it('cannot save an empty note', () => {
    renderComposer();

    expect(screen.getByRole('button', { name: 'Add note' })).toBeDisabled();
  });

  // Whitespace only is empty: the entity trims, so the request would 400.
  it('cannot save whitespace', async () => {
    renderComposer();

    await userEvent.type(screen.getByRole('textbox'), '   ');

    expect(screen.getByRole('button', { name: 'Add note' })).toBeDisabled();
  });

  it('sends the trimmed content', async () => {
    renderComposer();

    await userEvent.type(screen.getByRole('textbox'), '  A thought  ');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));

    expect(mutate).toHaveBeenCalledWith({ content: 'A thought' }, expect.anything());
  });

  it('clears the field once the note is saved', async () => {
    mutate.mockImplementation((_payload, opts) => opts.onSuccess());
    renderComposer();

    await userEvent.type(screen.getByRole('textbox'), 'A thought');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));

    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('keeps the draft when saving fails', async () => {
    mutate.mockImplementation((_payload, opts) => opts.onError());
    renderComposer();

    await userEvent.type(screen.getByRole('textbox'), 'A thought');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));

    expect(screen.getByRole('textbox')).toHaveValue('A thought');
    expect(screen.getByText('Could not save the note. Please try again.')).toBeInTheDocument();
  });
});

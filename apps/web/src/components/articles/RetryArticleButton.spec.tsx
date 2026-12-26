import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { RetryArticleButton } from './RetryArticleButton';

const { useReprocessArticle } = vi.hoisted(() => ({ useReprocessArticle: vi.fn() }));

vi.mock('@/hooks/useArticles', () => ({ useReprocessArticle }));

type MutateOptions = { onError?: (error: unknown) => void };

/** Shapes a rejection the way axios does, so errorCodeOf() can read it. */
const apiError = (errorCode: string) => ({ response: { data: { errorCode } } });

function mockMutation({
  isPending = false,
  failsWith,
}: { isPending?: boolean; failsWith?: string } = {}) {
  const mutate = vi.fn((_id: string, options?: MutateOptions) => {
    if (failsWith) options?.onError?.(apiError(failsWith));
  });
  useReprocessArticle.mockReturnValue({ mutate, isPending });
  return mutate;
}

function renderButton() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RetryArticleButton articleId="art-1" />
    </NextIntlClientProvider>,
  );
}

describe('RetryArticleButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queues a retry for the article it was given', async () => {
    const mutate = mockMutation();
    renderButton();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(mutate).toHaveBeenCalledWith('art-1', expect.anything());
  });

  it('disables itself while the retry is in flight', () => {
    mockMutation({ isPending: true });
    renderButton();

    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled();
  });

  it('explains a conflict with a running job', async () => {
    mockMutation({ failsWith: 'ARTICLE_PROCESSING_IN_FLIGHT' });
    renderButton();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      screen.getByText('This article is being processed right now. Wait for it to finish.'),
    ).toBeInTheDocument();
  });

  it('explains an article that finished while the list was stale', async () => {
    mockMutation({ failsWith: 'ARTICLE_ALREADY_PROCESSED' });
    renderButton();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.getByText('This article finished processing already.')).toBeInTheDocument();
  });

  it('falls back to a generic message for an unmapped code', async () => {
    mockMutation({ failsWith: 'SOMETHING_ELSE' });
    renderButton();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.getByText('Could not queue the retry. Please try again.')).toBeInTheDocument();
  });
});

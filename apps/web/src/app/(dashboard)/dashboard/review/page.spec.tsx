import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../../messages/en.json';
import ReviewPage from './page';
import type { DueReview } from '@/hooks/useReviews';

const { useReviewQueue } = vi.hoisted(() => ({ useReviewQueue: vi.fn() }));

vi.mock('@/hooks/useReviews', () => ({ useReviewQueue }));

// Mock the child: the page test only cares about progression, not the card UI.
vi.mock('@/components/reviews/ReviewCard', () => ({
  ReviewCard: ({ review, onGraded }: { review: DueReview; onGraded: () => void }) => (
    <div>
      <span data-testid="current-question">{review.questionText}</span>
      <button onClick={onGraded}>grade</button>
    </div>
  ),
}));

// Avoid needing the App Router context for <Link>.
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const q = (id: string, text: string): DueReview => ({
  reviewId: id,
  questionId: id,
  questionText: text,
  expectedAnswer: 'ans',
  difficulty: 'EASY',
  nextReviewAt: '2026-01-01T00:00:00.000Z',
  // The page does not render grade buttons; ReviewCard does, and it is mocked.
  preview: [],
});

function renderPage() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ReviewPage />
    </NextIntlClientProvider>,
  );
}

describe('ReviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows a loading state', () => {
    useReviewQueue.mockReturnValue({
      isLoading: true,
      isError: false,
      data: undefined,
    });
    renderPage();
    expect(screen.getByText(messages.reviews.loading)).toBeInTheDocument();
  });

  it('shows an error state', () => {
    useReviewQueue.mockReturnValue({
      isLoading: false,
      isError: true,
      data: undefined,
    });
    renderPage();
    expect(screen.getByText(messages.reviews.errors.generic)).toBeInTheDocument();
  });

  it('shows the empty state when nothing is due', () => {
    useReviewQueue.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { reviews: [], count: 0 },
    });
    renderPage();
    expect(screen.getByText(messages.reviews.empty)).toBeInTheDocument();
  });

  it('renders the first card with progress', () => {
    useReviewQueue.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { reviews: [q('a', 'Q1'), q('b', 'Q2')], count: 2 },
    });
    renderPage();
    expect(screen.getByTestId('current-question')).toHaveTextContent('Q1');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
  });

  it('advanes through the snapshot and reaches the done state', async () => {
    const user = userEvent.setup();
    useReviewQueue.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { reviews: [q('a', 'Q1'), q('a', 'Q2')], count: 2 },
    });
    renderPage();

    expect(screen.getByTestId('current-question')).toHaveTextContent('Q1');

    await user.click(screen.getByRole('button', { name: 'grade' }));
    expect(screen.getByTestId('current-question')).toHaveTextContent('Q2');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'grade' }));
    expect(screen.getByText(messages.reviews.doneTitle)).toBeInTheDocument();
  });
});

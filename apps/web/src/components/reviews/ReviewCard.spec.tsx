import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { ReviewCard } from './ReviewCard';
import { useAiGradeReview, useSelfGradeReview, type DueReview } from '@/hooks/useReviews';

const { selfGradeMutate, aiGradeMutate } = vi.hoisted(() => ({
  selfGradeMutate: vi.fn(),
  aiGradeMutate: vi.fn(),
}));

vi.mock('@/hooks/useReviews', () => ({
  useSelfGradeReview: () => ({
    mutate: selfGradeMutate,
    isPending: false,
    isError: false,
  }),
  useAiGradeReview: () => ({
    mutate: aiGradeMutate,
    isPending: false,
    isError: false,
  }),
}));

const review: DueReview = {
  reviewId: 'r1',
  questionId: 'q1',
  questionText: 'What is a closure?',
  expectedAnswer: 'A function bundled with its lexical scope',
  difficulty: 'MEDIUM',
  nextReviewAt: '2026-01-01T00:00:00.000Z',
};

function renderCard() {
  const onGraded = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ReviewCard review={review} onGraded={onGraded} />
    </NextIntlClientProvider>,
  );
  return { onGraded };
}

describe('ReviewCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the question and its difficulty', () => {
    renderCard();
    expect(screen.getByText('What is a closure?')).toBeInTheDocument();
    expect(screen.getByText('Medium')).toBeInTheDocument();
  });

  it('hides the expected answer until the user reveals it', () => {
    renderCard();
    expect(screen.queryByText(review.expectedAnswer)).not.toBeInTheDocument();
  });

  it('disables AI grading until an answer is typed', async () => {
    const user = userEvent.setup();
    renderCard();

    const aiButton = screen.getByRole('button', { name: /check with ai/i });
    expect(aiButton).toBeDisabled();

    await user.type(screen.getByRole('textbox'), 'a function with scope');
    expect(aiButton).toBeEnabled();
  });

  it('reveals the expected answer and grade buttons, then submits the grade', async () => {
    const user = userEvent.setup();
    const { onGraded } = renderCard();

    await user.type(screen.getByRole('textbox'), 'my answer');
    await user.click(screen.getByRole('button', { name: /reveal/i }));

    expect(screen.getByText(review.expectedAnswer)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /4 . Good/i }));

    expect(selfGradeMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        questionId: 'q1',
        quality: 4,
        userAnswer: 'my answer',
      }),
      expect.objectContaining({ onSuccess: onGraded }),
    );
  });

  it('sends the typed answer to AI grading', async () => {
    const user = userEvent.setup();
    renderCard();

    await user.type(screen.getByRole('textbox'), 'a closure remembers scope');
    await user.click(screen.getByRole('button', { name: /check with ai/i }));

    expect(aiGradeMutate).toHaveBeenCalledWith(
      { questionId: 'q1', userAnswer: 'a closure remembers scope' },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/en.json';
import { ReviewCard } from './ReviewCard';
import type { DueReview } from '@/hooks/useReviews';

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
  preview: [
    { quality: 0, interval: 1, repetitions: 0, easinessFactor: 1.7, easinessDelta: -0.8 },
    { quality: 1, interval: 1, repetitions: 0, easinessFactor: 1.96, easinessDelta: -0.54 },
    { quality: 2, interval: 1, repetitions: 0, easinessFactor: 2.18, easinessDelta: -0.32 },
    { quality: 3, interval: 15, repetitions: 3, easinessFactor: 2.36, easinessDelta: -0.14 },
    { quality: 4, interval: 15, repetitions: 3, easinessFactor: 2.5, easinessDelta: 0 },
    { quality: 5, interval: 15, repetitions: 3, easinessFactor: 2.6, easinessDelta: 0.1 },
  ],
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

  it('shows what each grade would do', async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole('button', { name: /reveal/i }));

    expect(screen.getByRole('button', { name: /5 . Perfect/i })).toHaveTextContent('15d');
    expect(screen.getByRole('button', { name: /5 . Perfect/i })).toHaveTextContent('+0.10 ease');
    expect(screen.getByRole('button', { name: /0 . Blackout/i })).toHaveTextContent('-0.80 ease');
  });

  it('marks the grade the Oracle suggests without committing it', async () => {
    const user = userEvent.setup();
    aiGradeMutate.mockImplementation(
      (_vars: unknown, options: { onSuccess: (data: unknown) => void }) =>
        options.onSuccess({
          evaluation: { quality: 3, correct: false, feedback: 'Close' },
        }),
    );
    renderCard();

    await user.type(screen.getByRole('textbox'), 'my answer');
    await user.click(screen.getByRole('button', { name: /check with ai/i }));

    expect(screen.getByText('Close')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3 . Hard/i })).toHaveTextContent('suggested');
    // ADR-0014 D4: evaluate advises, it does not grade.
    expect(selfGradeMutate).not.toHaveBeenCalled();
  });

  it('commits the grade the user confirms after AI feedback', async () => {
    const user = userEvent.setup();
    aiGradeMutate.mockImplementation(
      (_vars: unknown, options: { onSuccess: (data: unknown) => void }) =>
        options.onSuccess({
          evaluation: { quality: 3, correct: false, feedback: 'Close' },
        }),
    );
    const { onGraded } = renderCard();

    await user.type(screen.getByRole('textbox'), 'my answer');
    await user.click(screen.getByRole('button', { name: /check with ai/i }));
    // The user overrides the Oracle, which is the point of asking them.
    await user.click(screen.getByRole('button', { name: /4 . Good/i }));

    expect(selfGradeMutate).toHaveBeenCalledWith(
      expect.objectContaining({ questionId: 'q1', quality: 4, userAnswer: 'my answer' }),
      expect.objectContaining({ onSuccess: onGraded }),
    );
  });
});

import type { PromptTemplate } from './prompt.types.js';

export interface AnswerEvaluationInput {
  question: string;
  expectedAnswer: string;
  userAnswer: string;
}

export interface AnswerEvaluation {
  quality: number; // 0-5 SM-2 grade
  correct: boolean;
  feedback: string; // short, contructive
}

const MIN_QUALITY = 0;
const MAX_QUALITY = 5;

export const evaluateAnswerV1: PromptTemplate<
  AnswerEvaluationInput,
  AnswerEvaluation
> = {
  version: 'v1',
  description:
    'Grades a free-text answer against the expected answer, returns an SM-2 quality 0-5',
  systemPrompt: `You are a strict but fair technical reviewer grading a learner's recall.
        Compare the user's answer to the expected answer and grade on the SM-2 0-5 scale:
        5 = perfect recall; 4 = correct with minor omissions; 3 = correct but incomplete or effortful;
        2 = partially correct with key gaps; 1 = mostly wrong but some memory; 0 = completely wrong or blank.
        Judge conceptual correctness, not exact wording. Output ONLY valid JSON, no markdown.`,
  buildUserPrompt: ({ question, expectedAnswer, userAnswer }) => `
        Question:
        ${question}

        Expected answer:
        ${expectedAnswer}

        User's answer:
        ${userAnswer || '(no answer provided)'}

        Return JSON:
        {
            "quality": <integer 0-5>,
            "correct": <boolean, true if quality >= 3>,
            "feedback": "<one or two sentences: what was right, what was missing>"
        }
    `,
  parseResponse: (raw: string): AnswerEvaluation => {
    const cleaned = raw.replace(/```json\s*|\s*```/g, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<AnswerEvaluation>;

    const rounded = Math.round(Number(parsed.quality));
    if (Number.isNaN(rounded)) {
      throw new Error('AI evaluation returned a non-numeric quality');
    }
    // Clamp defensively - the LLM can drift outside 0-5.
    const quality = Math.min(MAX_QUALITY, Math.max(MIN_QUALITY, rounded));

    return {
      quality,
      correct:
        typeof parsed.correct === 'boolean' ? parsed.correct : quality >= 3,
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '',
    };
  },
};

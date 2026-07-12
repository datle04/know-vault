import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AnswerEvaluationService } from './answer-evaluation.service.js';
import type { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import type { AIProvider } from '../ai/providers/ai-provider.interface.js';

const mockGenerator = {
  name: 'gemini-2.5-flash',
  generateText: vi.fn(),
  generateJSON: vi.fn(),
  generateEmbedding: vi.fn(),
};

const mockPrisma = {
  aICallLog: { create: vi.fn() },
};

const input = {
  question: 'What is a closure?',
  expectedAnswer: 'A function bundled with its lexical scope.',
  userAnswer: 'A function that remembers its scope.',
};

describe('AnswerEvaluationService', () => {
  let service: AnswerEvaluationService;

  beforeEach(() => {
    vi.resetAllMocks();
    mockGenerator.name = 'gemini-2.5-flash';
    mockPrisma.aICallLog.create.mockResolvedValue({});
    service = new AnswerEvaluationService(
      mockGenerator as unknown as AIProvider,
      mockPrisma as unknown as PrismaService,
    );
  });

  it('returns the parsed evaluation from the AI response', async () => {
    mockGenerator.generateText.mockResolvedValue({
      text: '{"quality":4,"correct":true,"feedback":"Close"}',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.0001,
      latencyMs: 300,
    });

    const result = await service.evaluate(input, 'user-id');

    expect(result).toEqual({ quality: 4, correct: true, feedback: 'Close' });
  });

  it('logs a successful AI call with cost and tokens', async () => {
    mockGenerator.generateText.mockResolvedValue({
      text: '{"quality":5,"correct":true,"feedback":"ok"}',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.0001,
      latencyMs: 300,
    });

    await service.evaluate(input, 'user-id');

    expect(mockPrisma.aICallLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-id',
          provider: 'gemini-2.5-flash',
          operation: 'evaluate_answer',
          inputTokens: 100,
          outputTokens: 20,
          success: true,
        }),
      }),
    );
  });

  it('logs a failed call and rethrows when the provider errors', async () => {
    mockGenerator.generateText.mockRejectedValue(new Error('API down'));

    await expect(service.evaluate(input, 'user-id')).rejects.toThrow(
      'API down',
    );

    expect(mockPrisma.aICallLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          success: false,
          errorMessage: 'API down',
          costUsd: 0,
        }),
      }),
    );
  });

  it('clamps an out-of-range quality returned by the AI', async () => {
    mockGenerator.generateText.mockResolvedValue({
      text: '{"quality":9,"correct":true,"feedback":"x"}',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0,
      latencyMs: 100,
    });

    const result = await service.evaluate(input, 'user-id');
    expect(result.quality).toBe(5);
  });
});

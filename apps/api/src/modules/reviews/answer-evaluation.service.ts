import { Inject, Injectable, Logger } from '@nestjs/common';
import { AI_GENERATION_PROVIDER } from '../ai/providers/ai-provider.interface.js';
import type {
  AIProvider,
  GenerationResult,
} from '../ai/providers/ai-provider.interface.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { evaluateAnswerV1 } from '../ai/prompt-templates/evaluate-answer.v1.js';
import type {
  AnswerEvaluation,
  AnswerEvaluationInput,
} from '../ai/prompt-templates/evaluate-answer.v1.js';

@Injectable()
export class AnswerEvaluationService {
  private readonly logger = new Logger(AnswerEvaluationService.name);

  constructor(
    @Inject(AI_GENERATION_PROVIDER)
    private readonly generator: AIProvider,
    private readonly prisma: PrismaService,
  ) {}

  async evaluate(
    input: AnswerEvaluationInput,
    userId: string,
  ): Promise<AnswerEvaluation> {
    const prompt = `${evaluateAnswerV1.systemPrompt}\n\n${evaluateAnswerV1.buildUserPrompt(
      input,
    )}`;
    const result = await this.generateWithLogging(prompt, userId);
    return evaluateAnswerV1.parseResponse(result.text);
  }

  private async generateWithLogging(
    prompt: string,
    userId: string,
  ): Promise<GenerationResult> {
    try {
      const result = await this.generator.generateText(prompt, {
        temperature: 0.2,
        maxTokens: 512,
        json: true,
      });
      await this.logCall(userId, result, true);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.logCall(userId, null, false, message);
      throw err;
    }
  }

  private async logCall(
    userId: string,
    result: GenerationResult | null,
    success: boolean,
    errorMessage?: string,
  ): Promise<void> {
    await this.prisma.aICallLog.create({
      data: {
        userId,
        provider: this.generator.name,
        operation: 'evaluate_answer',
        inputTokens: result?.inputTokens ?? 0,
        outputTokens: result?.outputTokens ?? 0,
        costUsd: result?.costUsd ?? 0,
        latencyMs: result?.latencyMs ?? 0,
        success,
        errorMessage: errorMessage ?? null,
      },
    });
  }
}

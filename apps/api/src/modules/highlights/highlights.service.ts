import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createId } from '@paralleldrive/cuid2';
import {
  HIGHLIGHT_REPOSITORY,
  HighlightCreateResult,
  IHighlightRepository,
} from '../../domain/highlight/highlight.repository.js';
import { Highlight } from '../../domain/highlight/highlight.entity.js';
import { CreateHighlightDto } from './dto/create-highlight.dto.js';
import {
  HighlightResponse,
  toHighlightResponse,
} from './highlight-response.js';

@Injectable()
export class HighlightsService {
  constructor(
    @Inject(HIGHLIGHT_REPOSITORY)
    private readonly highlights: IHighlightRepository,
  ) {}

  async create(
    articleId: string,
    dto: CreateHighlightDto,
    userId: string,
  ): Promise<HighlightResponse> {
    const highlight = this.build(articleId, dto);

    this.assertCreated(await this.highlights.create(highlight, userId));

    return toHighlightResponse(highlight);
  }

  async delete(id: string, userId: string): Promise<void> {
    const deleted = await this.highlights.delete(id, userId);
    if (!deleted) {
      throw new NotFoundException({ errorCode: 'HIGHLIGHT_NOT_FOUND' });
    }
  }

  /**
   * The DTO cannot express that text must span the range, so the entity owns
   * that rule and this is where its error becomes a 400.
   */
  private build(articleId: string, dto: CreateHighlightDto): Highlight {
    try {
      return Highlight.create({
        id: createId(),
        articleId,
        startPos: dto.startPos,
        endPos: dto.endPos,
        text: dto.text,
        color: dto.color,
      });
    } catch (e) {
      throw new BadRequestException({
        errorCode: 'HIGHLIGHT_INVALID',
        message: e instanceof Error ? e.message : undefined,
      });
    }
  }

  private assertCreated(result: HighlightCreateResult): void {
    if (result.ok) return;

    if (result.reason === 'ANCHOR_MISMATCH') {
      throw new ConflictException({ errorCode: 'HIGHLIGHT_ANCHOR_MISMATCH' });
    }
    if (result.reason === 'OVERLAPS_EXISTING') {
      throw new ConflictException({ errorCode: 'HIGHLIGHT_OVERLAPS_EXISTING' });
    }

    // 404, not 403: see ADR-0013.
    throw new NotFoundException({ errorCode: 'ARTICLE_NOT_FOUND' });
  }
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { HighlightsService } from './highlights.service.js';
import type { IHighlightRepository } from '../../domain/highlight/highlight.repository.js';

const repo = {
  create: vi.fn(),
  findAllByArticle: vi.fn(),
  delete: vi.fn(),
};

const dto = { startPos: 2, endPos: 8, text: 'B-tree' };

describe('HighlightsService', () => {
  let service: HighlightsService;

  beforeEach(() => {
    vi.resetAllMocks();
    repo.create.mockResolvedValue({ ok: true });
    service = new HighlightsService(repo as unknown as IHighlightRepository);
  });

  describe('create()', () => {
    it('returns the stored highlight with the default color', async () => {
      const result = await service.create('art-1', dto, 'user-1');

      expect(result).toMatchObject({
        articleId: 'art-1',
        startPos: 2,
        endPos: 8,
        text: 'B-tree',
        color: 'yellow',
      });
      expect(result.id).toBeTypeOf('string');
    });

    it('passes the authenticated user to the repository', async () => {
      await service.create('art-1', dto, 'user-1');

      expect(repo.create).toHaveBeenCalledWith(expect.anything(), 'user-1');
    });

    it('rejects text that does not span the range', async () => {
      await expect(
        service.create('art-1', { ...dto, text: 'B-tr' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('maps an unknown article to 404', async () => {
      repo.create.mockResolvedValue({ ok: false, reason: 'ARTICLE_NOT_FOUND' });

      await expect(service.create('art-1', dto, 'user-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('maps a stale anchor to 409', async () => {
      repo.create.mockResolvedValue({ ok: false, reason: 'ANCHOR_MISMATCH' });

      await expect(
        service.create('art-1', dto, 'user-1'),
      ).rejects.toMatchObject({
        response: { errorCode: 'HIGHLIGHT_ANCHOR_MISMATCH' },
      });
    });

    it('maps an overlap to 409 with its own code', async () => {
      repo.create.mockResolvedValue({ ok: false, reason: 'OVERLAPS_EXISTING' });

      const call = service.create('art-1', dto, 'user-1');
      await expect(call).rejects.toThrow(ConflictException);
      await expect(call).rejects.toMatchObject({
        response: { errorCode: 'HIGHLIGHT_OVERLAPS_EXISTING' },
      });
    });
  });

  describe('delete()', () => {
    it('resolves when a row was removed', async () => {
      repo.delete.mockResolvedValue(true);

      await expect(service.delete('hl-1', 'user-1')).resolves.toBeUndefined();
      expect(repo.delete).toHaveBeenCalledWith('hl-1', 'user-1');
    });

    it('throws 404 when nothing matched', async () => {
      repo.delete.mockResolvedValue(false);

      await expect(service.delete('hl-1', 'user-1')).rejects.toMatchObject({
        response: { errorCode: 'HIGHLIGHT_NOT_FOUND' },
      });
    });
  });
});

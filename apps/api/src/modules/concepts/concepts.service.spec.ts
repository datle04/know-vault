import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConceptsService } from './concepts.service.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';

const mockRepo = {
  findAllByUser: vi.fn(),
  findByIdForUser: vi.fn(),
  findRelated: vi.fn(),
  findGraph: vi.fn(),
  findSimilar: vi.fn(),
  saveLink: vi.fn(),
  deleteLink: vi.fn(),
};

describe('ConceptsService', () => {
  let service: ConceptsService;

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConceptsService,
        { provide: CONCEPT_REPOSITORY, useValue: mockRepo },
      ],
    }).compile();

    service = module.get<ConceptsService>(ConceptsService);
  });

  describe('findOne()', () => {
    it('throws NotFoundException when the concept is not owned', async () => {
      mockRepo.findByIdForUser.mockResolvedValue(null);
      await expect(service.findOne('c1', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findRelated()', () => {
    it('verifies ownership before querying neighbours', async () => {
      mockRepo.findByIdForUser.mockResolvedValue(null);
      await expect(service.findRelated('c1', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockRepo.findRelated).not.toHaveBeenCalled();
    });
  });

  describe('findSimilar()', () => {
    it('verifies ownership before running the vector query', async () => {
      mockRepo.findByIdForUser.mockResolvedValue(null);
      await expect(service.findSimilar('c1', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockRepo.findSimilar).not.toHaveBeenCalled();
    });

    it('returns semantic neighbours with a count', async () => {
      mockRepo.findByIdForUser.mockResolvedValue({ id: 'c1' });
      mockRepo.findSimilar.mockResolvedValue([
        {
          id: 'c2',
          name: 'X',
          relation: 'RELATED',
          strength: 0.8,
          source: 'VECTOR',
        },
      ]);

      const result = await service.findSimilar('c1', 'user-id');
      expect(result).toEqual({
        similar: [
          {
            id: 'c2',
            name: 'X',
            relation: 'RELATED',
            strength: 0.8,
            source: 'VECTOR',
          },
        ],
        count: 1,
      });
    });
  });

  describe('createLink()', () => {
    it('creates a link with defaults and returns its shape', async () => {
      mockRepo.saveLink.mockResolvedValue(true);

      const result = await service.createLink('c1', 'user-id', {
        targetId: 'c2',
        relation: 'PREREQUISITE',
      });

      expect(result).toEqual({
        sourceId: 'c1',
        targetId: 'c2',
        relation: 'PREREQUISITE',
        strength: 0.5,
        source: 'USER_CREATED',
      });
    });

    it('maps a self-link to a 400 with an error code', async () => {
      await expect(
        service.createLink('c1', 'user-id', { targetId: 'c1' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockRepo.saveLink).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when a concept is not owned', async () => {
      mockRepo.saveLink.mockResolvedValue(false);
      await expect(
        service.createLink('c1', 'user-id', { targetId: 'c2' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('deleteLink()', () => {
    it('throws NotFoundException when nothing was deleted', async () => {
      mockRepo.deleteLink.mockResolvedValue(false);
      await expect(service.deleteLink('c1', 'c2', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});

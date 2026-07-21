import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CONCEPT_REPOSITORY,
  IConceptRepository,
} from '../../domain/concept/concept.repository.js';
import { ConceptLink } from '../../domain/concept/concept-link.entity.js';
import { LinkRelation } from '../../domain/concept/link-relation.vo.js';
import { ListConceptsQueryDto } from './dto/list-concepts-query.dto.js';
import { CreateConceptLinkDto } from './dto/create-concept-link.dto.js';

@Injectable()
export class ConceptsService {
  constructor(
    @Inject(CONCEPT_REPOSITORY)
    private readonly concepts: IConceptRepository,
  ) {}

  async findAll(userId: string, query: ListConceptsQueryDto) {
    const concepts = await this.concepts.findAllByUser(userId, query.search);
    return { concepts, total: concepts.length };
  }

  async findOne(id: string, userId: string) {
    const concept = await this.concepts.findByIdForUser(id, userId);
    if (!concept) {
      throw new NotFoundException({ errorCode: 'CONCEPT_NOT_FOUND' });
    }
    return concept;
  }

  async findRelated(id: string, userId: string) {
    const concept = await this.concepts.findByIdForUser(id, userId);
    if (!concept) {
      throw new NotFoundException({ errorCode: 'CONCEPT_NOT_FOUND' });
    }

    const related = await this.concepts.findRelated(id, userId);
    return { related, count: related.length };
  }

  async findGraph(userId: string) {
    return this.concepts.findGraph(userId);
  }

  async findSimilar(id: string, userId: string) {
    const concept = await this.concepts.findByIdForUser(id, userId);
    if (!concept) {
      throw new NotFoundException({ errorCode: 'CONCEPT_NOT_FOUND' });
    }

    const similar = await this.concepts.findSimilar(id, userId);
    return { similar, count: similar.length };
  }

  async createLink(
    sourceId: string,
    userId: string,
    dto: CreateConceptLinkDto,
  ) {
    let link: ConceptLink;
    try {
      // The aggregate enforces the invariants (no self-link, strength in [0, 1])
      link = ConceptLink.create({
        sourceId,
        targetId: dto.targetId,
        relation: LinkRelation.from(dto.relation ?? 'RELATED'),
        strength: dto.strength,
      });
    } catch (err) {
      throw new BadRequestException({
        errorCode: 'INVALID_CONCEPT_LINK',
        context: { reason: err instanceof Error ? err.message : String(err) },
      });
    }

    const saved = await this.concepts.saveLink(link, userId);
    if (!saved) {
      // Either concept is missing or belongs to someone else - same answer.
      throw new NotFoundException({ errorCode: 'CONCEPT_NOT_FOUND' });
    }

    return {
      sourceId: link.sourceId,
      targetId: link.targetId,
      relation: link.relation.toString(),
      strength: link.strength,
      source: 'USER_CREATED',
    };
  }

  async deleteLink(sourceId: string, targetId: string, userId: string) {
    const deleted = await this.concepts.deleteLink(sourceId, targetId, userId);
    if (!deleted) {
      throw new NotFoundException({ errorCode: 'CONCEPT_LINK_NOT_FOUND' });
    }
  }
}

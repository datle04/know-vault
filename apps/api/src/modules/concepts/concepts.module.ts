import { Module } from '@nestjs/common';
import { ConceptsController } from './concepts.controller.js';
import { ConceptsService } from './concepts.service.js';
import { ConceptEmbeddingService } from './concept-embedding.service.js';
import { AiModule } from '../ai/providers/ai.module.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';
import { PrismaConceptRepository } from '../../infrastructure/persistence/prisma-concept.repository.js';

@Module({
  imports: [AiModule],
  controllers: [ConceptsController],
  providers: [
    ConceptsService,
    ConceptEmbeddingService,
    { provide: CONCEPT_REPOSITORY, useClass: PrismaConceptRepository },
  ],
  exports: [ConceptEmbeddingService, CONCEPT_REPOSITORY],
})
export class ConceptsModule {}

import { Module } from '@nestjs/common';
import { ConceptsController } from './concepts.controller.js';
import { ConceptsService } from './concepts.service.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';
import { PrismaConceptRepository } from '../../infrastructure/persistence/prisma-concept.repository.js';

@Module({
  controllers: [ConceptsController],
  providers: [
    ConceptsService,
    { provide: CONCEPT_REPOSITORY, useClass: PrismaConceptRepository },
  ],
})
export class ConceptsModule {}

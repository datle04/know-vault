import { Module } from '@nestjs/common';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';
import { NOTE_REPOSITORY } from '../../domain/note/note.repository.js';
import { PrismaNoteRepository } from '../../infrastructure/persistence/prisma-note.repository.js';
import { ConceptsModule } from '../concepts/concepts.module.js';

@Module({
  imports: [ConceptsModule], // CONCEPT_REPOSITORY, for the orphan sweep
  controllers: [NotesController],
  providers: [
    NotesService,
    { provide: NOTE_REPOSITORY, useClass: PrismaNoteRepository },
  ],
})
export class NotesModule {}

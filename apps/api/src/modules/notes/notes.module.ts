import { Module } from '@nestjs/common';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';
import { NoteConceptSuggester } from './note-concept-suggester.service.js';
import { NOTE_REPOSITORY } from '../../domain/note/note.repository.js';
import { PrismaNoteRepository } from '../../infrastructure/persistence/prisma-note.repository.js';
import { ConceptsModule } from '../concepts/concepts.module.js';
import { AiModule } from '../ai/providers/ai.module.js';

@Module({
  imports: [
    ConceptsModule, // CONCEPT_REPOSITORY, for the orphan sweep and suggestions
    AiModule, // AI_EMBEDDING_PROVIDER, for the note suggester
  ],
  controllers: [NotesController],
  providers: [
    NotesService,
    NoteConceptSuggester,
    { provide: NOTE_REPOSITORY, useClass: PrismaNoteRepository },
  ],
})
export class NotesModule {}

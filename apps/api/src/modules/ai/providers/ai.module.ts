import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GeminiProvider } from './gemini.provider.js';
import {
  EMBEDDING_DIMENSIONS,
  GeminiEmbeddingProvider,
} from './gemini-embedding.provider.js';
import { CachingEmbeddingProvider } from './caching-embedding.provider.js';
import {
  EMBEDDING_CACHE_STORE,
  type EmbeddingCacheStore,
} from './embedding-cache.store.js';
import { PrismaEmbeddingCacheStore } from '../../../infrastructure/persistence/prisma-embedding-cache.store.js';
import {
  AI_GENERATION_PROVIDER,
  AI_EMBEDDING_PROVIDER,
  CACHED_EMBEDDING_PROVIDER,
  type AIProvider,
} from './ai-provider.interface.js';

@Module({
  providers: [
    {
      provide: AI_GENERATION_PROVIDER,
      useFactory: (config: ConfigService) =>
        new GeminiProvider(config.getOrThrow<string>('GEMINI_API_KEY')),
      inject: [ConfigService],
    },
    {
      provide: AI_EMBEDDING_PROVIDER,
      useFactory: (config: ConfigService) =>
        new GeminiEmbeddingProvider(
          config.getOrThrow<string>('GEMINI_API_KEY'),
        ),
      inject: [ConfigService],
    },
    { provide: EMBEDDING_CACHE_STORE, useClass: PrismaEmbeddingCacheStore },
    {
      // Only for callers whose vectors no table owns: a search query and the
      // note suggester. The pipeline keeps the raw token, because
      // ArticleChunk and Concept already store theirs (ADR-0019).
      provide: CACHED_EMBEDDING_PROVIDER,
      useFactory: (inner: AIProvider, store: EmbeddingCacheStore) =>
        new CachingEmbeddingProvider(
          inner,
          store,
          EMBEDDING_DIMENSIONS,
          new Logger(CachingEmbeddingProvider.name),
        ),
      inject: [AI_EMBEDDING_PROVIDER, EMBEDDING_CACHE_STORE],
    },
  ],
  exports: [
    AI_GENERATION_PROVIDER,
    AI_EMBEDDING_PROVIDER,
    CACHED_EMBEDDING_PROVIDER,
  ],
})
export class AiModule {}

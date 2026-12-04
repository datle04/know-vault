import { createHash } from 'node:crypto';
import type {
  AIProvider,
  EmbeddingResult,
  GenerationOptions,
  GenerationResult,
} from './ai-provider.interface.js';
import type { EmbeddingCacheStore } from './embedding-cache.store.js';

/** Structural, so the decorator stays testable without a Nest container. */
export interface CacheLogger {
  warn(message: string): void;
}

/**
 * Memoises `generateEmbedding`, which is a pure function of (text, model).
 * Wraps only the callers whose vectors no table owns — a search query and the
 * note suggester. See ADR-0019.
 */
export class CachingEmbeddingProvider implements AIProvider {
  readonly name: string;
  /** Collapses concurrent identical calls, such as a debounced search box. */
  private readonly inFlight = new Map<string, Promise<EmbeddingResult>>();

  constructor(
    private readonly inner: AIProvider,
    private readonly store: EmbeddingCacheStore,
    private readonly dimensions: number,
    private readonly logger?: CacheLogger,
  ) {
    // The model identity is what callers log and what keys the cache.
    this.name = inner.name;
  }

  async generateEmbedding(text: string): Promise<EmbeddingResult> {
    // The exact text, unnormalised: trimming here would change what the
    // pipeline sends and invalidate every embedding already stored.
    const hash = createHash('sha256').update(text).digest('hex');

    const inFlight = this.inFlight.get(hash);
    if (inFlight) return inFlight;

    const pending = this.resolve(hash, text);
    this.inFlight.set(hash, pending);
    try {
      return await pending;
    } finally {
      this.inFlight.delete(hash);
    }
  }

  private async resolve(hash: string, text: string): Promise<EmbeddingResult> {
    const start = Date.now();
    const cached = await this.read(hash);

    if (cached) {
      return {
        embedding: cached,
        inputTokens: 0,
        costUsd: 0,
        latencyMs: Date.now() - start,
      };
    }

    const result = await this.inner.generateEmbedding(text);
    await this.write(hash, result.embedding);
    return result;
  }

  /** A cache that cannot be read must not fail the request it was serving. */
  private async read(hash: string): Promise<number[] | null> {
    try {
      const row = await this.store.get(hash, this.inner.name);
      if (!row) return null;

      if (row.dimensions !== this.dimensions) {
        // Same model name, different output size: the row predates a config
        // change and would surface as a pgvector dimension error mid-query.
        this.logger?.warn(
          `cached ${this.inner.name} embedding has ${row.dimensions} dimensions, expected ${this.dimensions}`,
        );
        return null;
      }
      return row.vector;
    } catch (err) {
      this.logger?.warn(`embedding cache read failed: ${String(err)}`);
      return null;
    }
  }

  private async write(hash: string, vector: number[]): Promise<void> {
    if (vector.length !== this.dimensions) {
      this.logger?.warn(
        `${this.inner.name} returned ${vector.length} dimensions, expected ${this.dimensions}; not cached`,
      );
      return;
    }
    try {
      await this.store.set(hash, this.inner.name, vector);
    } catch (err) {
      // The embedding succeeded; only the write to the cache did not.
      this.logger?.warn(`embedding cache write failed: ${String(err)}`);
    }
  }

  generateText(
    prompt: string,
    options?: GenerationOptions,
  ): Promise<GenerationResult> {
    return this.inner.generateText(prompt, options);
  }

  generateJSON<T>(prompt: string, options?: GenerationOptions): Promise<T> {
    return this.inner.generateJSON<T>(prompt, options);
  }
}

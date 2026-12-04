import { RRF_K, reciprocalRankFusion } from './rrf.js';
import type { RetrievalHit, RetrievalParams, Retriever } from './retriever.js';

/** Fuse deeper than the page: a result ranked 11th by one side can win. */
const DEPTH_FACTOR = 3;
const MIN_DEPTH = 30;

/** Structural, so this class keeps zero framework imports. */
export interface RetrievalLogger {
  warn(message: string): void;
}

/**
 * Exploration 1 Approach C. No `@Injectable()`: the two sides are bound by
 * token in ArticlesModule, so the wiring has to name them (ADR-0018).
 */
export class HybridRetriever implements Retriever {
  readonly name: string;

  constructor(
    private readonly lexical: Retriever,
    private readonly semantic: Retriever,
    private readonly k: number = RRF_K,
    /** [lexical, semantic]; the lexical side is the noisier of the two. */
    private readonly weights?: readonly number[],
    private readonly logger?: RetrievalLogger,
  ) {
    const suffix = [
      k === RRF_K ? '' : `-k${k}`,
      weights ? `-w${weights.join(':')}` : '',
    ].join('');
    this.name = `hybrid${suffix}`;
  }

  async retrieve(params: RetrievalParams): Promise<RetrievalHit[]> {
    const offset = params.offset ?? 0;
    const depth = Math.max((params.limit + offset) * DEPTH_FACTOR, MIN_DEPTH);
    const deep = { ...params, limit: depth, offset: 0 };

    // Fail open. The semantic side needs an embedding API call first, so a 429
    // there must degrade search to lexical rather than fail the request.
    const settled = await Promise.allSettled([
      this.lexical.retrieve(deep),
      this.semantic.retrieve(deep),
    ]);

    const lists: string[][] = [];
    const weights: number[] = [];

    for (const [index, result] of settled.entries()) {
      if (result.status === 'fulfilled') {
        lists.push(result.value.map((hit) => hit.id));
        weights.push(this.weights?.[index] ?? 1);
        continue;
      }
      // Degrading silently would make a half-broken search look healthy.
      this.logger?.warn(
        `${index === 0 ? 'lexical' : 'semantic'} retrieval failed, serving the other side: ${String(result.reason)}`,
      );
    }

    if (lists.length === 0) {
      throw new AggregateError(
        settled.flatMap((r) => (r.status === 'rejected' ? [r.reason] : [])),
        'Both retrievers failed',
      );
    }

    return reciprocalRankFusion(lists, this.k, weights).slice(
      offset,
      offset + params.limit,
    );
  }

  async count(params: Omit<RetrievalParams, 'limit' | 'offset'>) {
    // The semantic side scores every embedded article, so this bounds the union
    // rather than measuring it. The search path uses hasMore instead (ADR-0018).
    return this.semantic.count(params);
  }
}

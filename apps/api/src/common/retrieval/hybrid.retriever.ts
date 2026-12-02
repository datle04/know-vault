import { RRF_K, reciprocalRankFusion } from './rrf.js';
import type { RetrievalHit, RetrievalParams, Retriever } from './retriever.js';

/** Fuse deeper than the page: a result ranked 11th by one side can win. */
const DEPTH_FACTOR = 3;
const MIN_DEPTH = 30;

/**
 * Exploration 1 Approach C. No `@Injectable()` yet: wiring it needs explicit
 * tokens for the two sides, which lands with `/api/search`.
 */
export class HybridRetriever implements Retriever {
  readonly name: string;

  constructor(
    private readonly lexical: Retriever,
    private readonly semantic: Retriever,
    private readonly k: number = RRF_K,
    /** [lexical, semantic]; the lexical side is the noisier of the two. */
    private readonly weights?: readonly number[],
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

    const [lexical, semantic] = await Promise.all([
      this.lexical.retrieve({ ...params, limit: depth, offset: 0 }),
      this.semantic.retrieve({ ...params, limit: depth, offset: 0 }),
    ]);

    return reciprocalRankFusion(
      [lexical.map((h) => h.id), semantic.map((h) => h.id)],
      this.k,
      this.weights,
    ).slice(offset, offset + params.limit);
  }

  async count(params: Omit<RetrievalParams, 'limit' | 'offset'>) {
    // The semantic side scores every embedded article, so it bounds the union.
    return this.semantic.count(params);
  }
}

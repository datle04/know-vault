/** Shapes of the committed benchmark fixtures. */
export type CorpusArticle = {
  id: string;
  slug: string;
  title: string;
  url: string;
  content: string;
};

export type Corpus = {
  version: number;
  model: string;
  articles: CorpusArticle[];
};

/** Keyed `<articleId>:<chunkOrder>`, so a re-chunk that shifts orders fails loud. */
export type ChunkEmbeddings = {
  model: string;
  dimensions: number;
  vectors: Record<string, number[]>;
  /** Keyed by query id. Committed so the benchmark measures SQL, not the API. */
  queryVectors: Record<string, number[]>;
};

export type QueryKind = 'keyword' | 'paraphrase' | 'mixed';

export type BenchmarkQuery = {
  id: string;
  text: string;
  kind: QueryKind;
  relevantArticleIds: string[];
};

export type QuerySet = {
  version: number;
  /** Guards against a grown corpus silently invalidating the judgements. */
  judgedAgainstArticleCount: number;
  queries: BenchmarkQuery[];
};

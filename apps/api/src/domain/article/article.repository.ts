import { Article } from './article.entity.js';

// DI token for the article repository (interface lives in domain, impl in infra)
export const ARTICLE_REPOSITORY = 'ARTICLE_REPOSITORY';

export interface IArticleRepository {
  findById(id: string): Promise<Article | null>;
  findByUrlHash(userId: string, urlHash: string): Promise<Article | null>;
  save(article: Article): Promise<void>;
  delete(id: string): Promise<void>;
}

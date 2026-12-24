import { createHash } from 'crypto';
import { Entity } from '../shared/entity.js';
import { ArticleStatus } from './article-status.vo.js';
import { ArticleUrl } from './article-url.vo.js';
import { ArticleSavedEvent } from './events/article-saved.event.js';

const WORDS_PER_MINUTE = 200;

// Props for a brand new article. Derived fields are computed by the entity
export interface CreateArticleProps {
  id: string;
  userId: string;
  url: ArticleUrl;
  title: string;
  content: string;
  author?: string | null;
  siteName?: string | null;
  publishedAt?: Date | null;
  language?: string;
}

// Full persisted state, used to rebuild an article from the database
export interface ReconstituteArticleProps {
  id: string;
  userId: string;
  url: ArticleUrl;
  title: string;
  author: string | null;
  siteName: string | null;
  publishedAt: Date | null;
  savedAt: Date;
  content: string;
  contentHash: string;
  wordCount: number;
  readingTimeMin: number;
  language: string;
  languageConfidence: number | null;
  languageDetectedBy: string | null;
  status: ArticleStatus;
  processedAt: Date | null;
  processingError: string | null;
  aiCost: number;
}

export class Article extends Entity {
  readonly id: string;
  readonly userId: string;
  readonly url: ArticleUrl;
  readonly savedAt: Date;

  private _title: string;
  private _author: string | null;
  private _siteName: string | null;
  private _publishedAt: Date | null;
  private _content: string;
  private _contentHash: string;
  private _wordCount: number;
  private _readingTimeMin: number;
  private _language: string;
  private _languageConfidence: number | null;
  private _languageDetectedBy: string | null;
  private _status: ArticleStatus;
  private _processedAt: Date | null;
  private _processingError: string | null;
  private _aiCost: number;

  private constructor(props: ReconstituteArticleProps) {
    super();
    this.id = props.id;
    this.userId = props.userId;
    this.url = props.url;
    this.savedAt = props.savedAt;
    this._title = props.title;
    this._author = props.author;
    this._siteName = props.siteName;
    this._publishedAt = props.publishedAt;
    this._content = props.content;
    this._contentHash = props.contentHash;
    this._wordCount = props.wordCount;
    this._readingTimeMin = props.readingTimeMin;
    this._language = props.language;
    this._languageConfidence = props.languageConfidence;
    this._languageDetectedBy = props.languageDetectedBy;
    this._status = props.status;
    this._processedAt = props.processedAt;
    this._processingError = props.processingError;
    this._aiCost = props.aiCost;
  }

  // Factory for a new article: computes derived fields and emits an event
  static create(props: CreateArticleProps): Article {
    const content = props.content;
    const wordCount = Article.countWords(content);

    const article = new Article({
      id: props.id,
      userId: props.userId,
      url: props.url,
      title: props.title,
      author: props.author ?? null,
      siteName: props.siteName ?? null,
      publishedAt: props.publishedAt ?? null,
      savedAt: new Date(),
      content,
      contentHash: Article.hashContent(content),
      wordCount,
      readingTimeMin: Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE)),
      language: props.language ?? 'en',
      languageConfidence: null,
      languageDetectedBy: null,
      status: ArticleStatus.PENDING,
      processedAt: null,
      processingError: null,
      aiCost: 0,
    });

    article.addEvent(new ArticleSavedEvent(article.id, article.userId));
    return article;
  }

  // Factory: restore from DB, NO emit event
  static reconstitute(props: ReconstituteArticleProps): Article {
    return new Article(props);
  }

  // State transitions - invariants enforced
  markAsProcessing(): void {
    if (!this._status.isPending()) {
      throw new Error(
        `Cannot mark article as processing: current status is ${this._status.toString()}`,
      );
    }
    this._status = ArticleStatus.PROCESSING;
  }

  markAsProcessed(props?: {
    title?: string;
    language?: string;
    aiCost?: number;
  }): void {
    if (!this._status.isProcessing()) {
      throw new Error(
        `Cannot mark article as processed: current status is ${this._status.toString()}`,
      );
    }
    if (props?.title !== undefined) this._title = props.title;
    if (props?.language !== undefined) this._language = props.language;
    if (props?.aiCost !== undefined) this._aiCost = props.aiCost;
    this._status = ArticleStatus.PROCESSED;
    this._processedAt = new Date();
  }

  markAsFailed(error: string): void {
    if (!this._status.isProcessing()) {
      throw new Error(
        `Cannot mark as failed: current status is ${this._status.toString()}`,
      );
    }
    this._status = ArticleStatus.FAILED;
    this._processingError = error;
  }

  /** Back to the queue. A crashed PROCESSING run is retryable too: nothing is
   *  working on it, the process that was died. */
  markForRetry(): void {
    if (this._status.isProcessed()) {
      throw new Error(
        `Cannot retry article: current status is ${this._status.toString()}`,
      );
    }
    this._status = ArticleStatus.PENDING;
    this._processingError = null;
  }

  // Getters
  get title(): string {
    return this._title;
  }
  get author(): string | null {
    return this._author;
  }
  get siteName(): string | null {
    return this._siteName;
  }
  get publishedAt(): Date | null {
    return this._publishedAt;
  }
  get content(): string {
    return this._content;
  }
  get contentHash(): string {
    return this._contentHash;
  }
  get wordCount(): number {
    return this._wordCount;
  }
  get readingTimeMin(): number {
    return this._readingTimeMin;
  }
  get language(): string {
    return this._language;
  }
  get languageConfidence(): number | null {
    return this._languageConfidence;
  }
  get languageDetectedBy(): string | null {
    return this._languageDetectedBy;
  }
  get status(): ArticleStatus {
    return this._status;
  }
  get processedAt(): Date | null {
    return this._processedAt;
  }
  get processingError(): string | null {
    return this._processingError;
  }
  get aiCost(): number {
    return this._aiCost;
  }

  // Private helpers
  private static hashContent(content: string): string {
    return createHash('sha256').update(content).digest('hex');
  }
  private static countWords(content: string): number {
    return content.trim().split(/\s+/).length;
  }
}

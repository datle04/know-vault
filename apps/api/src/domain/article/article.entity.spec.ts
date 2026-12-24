import { describe, it, expect } from 'vitest';
import { Article } from './article.entity.js';
import { ArticleStatus } from './article-status.vo.js';
import { ArticleUrl } from './article-url.vo.js';
import { ArticleSavedEvent } from './events/article-saved.event.js';

const makeUrl = () => ArticleUrl.create('https://example.com/article');

const makeCreateProps = () => ({
  id: 'test-id',
  userId: 'user-id',
  url: makeUrl(),
  title: 'Test Article',
  content: 'hello world from the article body',
});

const makeReconstituteProps = () => ({
  id: 'test-id',
  userId: 'user-id',
  url: makeUrl(),
  title: 'Test Article',
  author: null,
  siteName: null,
  publishedAt: null,
  savedAt: new Date(),
  content: 'hello world',
  contentHash: 'persisted-hash',
  wordCount: 2,
  readingTimeMin: 1,
  language: 'en',
  languageConfidence: null,
  languageDetectedBy: null,
  status: ArticleStatus.PENDING,
  processedAt: null,
  processingError: null,
  aiCost: 0,
});

describe('Article', () => {
  describe('create()', () => {
    it('creates article with PENDING status', () => {
      const article = Article.create(makeCreateProps());
      expect(article.status.isPending()).toBe(true);
    });

    it('emits ArticleSavedEvent', () => {
      const article = Article.create(makeCreateProps());
      const events = article.pullEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toBeInstanceOf(ArticleSavedEvent);
    });

    it('computes wordCount, readingTime and a sha256 contentHash', () => {
      const article = Article.create({
        ...makeCreateProps(),
        content: 'one two three four five',
      });
      expect(article.wordCount).toBe(5);
      expect(article.readingTimeMin).toBe(1);
      expect(article.contentHash).toHaveLength(64);
    });

    it('sets savedAt to current time', () => {
      const before = new Date();
      const article = Article.create(makeCreateProps());
      expect(article.savedAt.getTime()).toBeGreaterThanOrEqual(
        before.getTime(),
      );
    });
  });

  describe('reconstitute()', () => {
    it('does NOT emit events', () => {
      const article = Article.reconstitute(makeReconstituteProps());
      expect(article.pullEvents()).toHaveLength(0);
    });

    it('trusts the persisted contentHash (does not recompute)', () => {
      const article = Article.reconstitute(makeReconstituteProps());
      expect(article.contentHash).toBe('persisted-hash');
    });
  });

  describe('pullEvents()', () => {
    it('clears events after pulling', () => {
      const article = Article.create(makeCreateProps());
      article.pullEvents();
      expect(article.pullEvents()).toHaveLength(0);
    });
  });

  describe('markAsProcessing()', () => {
    it('transitions PENDING -> PROCESSING', () => {
      const article = Article.create(makeCreateProps());
      article.markAsProcessing();
      expect(article.status.isProcessing()).toBe(true);
    });

    it('throws if not PENDING', () => {
      const article = Article.create(makeCreateProps());
      article.markAsProcessing();
      expect(() => article.markAsProcessing()).toThrow();
    });
  });

  describe('markAsProcessed()', () => {
    it('transitions PROCESSING -> PROCESSED, records processedAt and aiCost', () => {
      const article = Article.create(makeCreateProps());
      article.markAsProcessing();
      article.markAsProcessed({
        title: 'New Title',
        language: 'en',
        aiCost: 0.0002,
      });
      expect(article.status.isProcessed()).toBe(true);
      expect(article.processedAt).toBeInstanceOf(Date);
      expect(article.aiCost).toBe(0.0002);
    });

    it('throws if not PROCESSING', () => {
      expect(() =>
        Article.create(makeCreateProps()).markAsProcessed(),
      ).toThrow();
    });
  });

  describe('markAsFailed()', () => {
    it('transitions PROCESSING -> FAILED and stores the error', () => {
      const article = Article.create(makeCreateProps());
      article.markAsProcessing();
      article.markAsFailed('boom');
      expect(article.status.isFailed()).toBe(true);
      expect(article.processingError).toBe('boom');
    });

    it('throws if not PROCESSING', () => {
      const article = Article.create(makeCreateProps());
      expect(() => article.markAsFailed('x')).toThrow();
    });
  });

  describe('markForRetry()', () => {
    it('sends a FAILED article back to PENDING and clears the error', () => {
      const article = Article.reconstitute({
        ...makeReconstituteProps(),
        status: ArticleStatus.FAILED,
        processingError: '503 UNAVAILABLE',
      });

      article.markForRetry();

      expect(article.status.isPending()).toBe(true);
      expect(article.processingError).toBeNull();
    });

    it('retries a PROCESSING article: a crashed run holds nothing', () => {
      const article = Article.reconstitute({
        ...makeReconstituteProps(),
        status: ArticleStatus.PROCESSING,
      });

      article.markForRetry();

      expect(article.status.isPending()).toBe(true);
    });

    it('refuses a PROCESSED article', () => {
      const article = Article.reconstitute({
        ...makeReconstituteProps(),
        status: ArticleStatus.PROCESSED,
        processedAt: new Date(),
      });

      expect(() => article.markForRetry()).toThrow();
    });

    it('is a no-op on a PENDING article', () => {
      const article = Article.reconstitute(makeReconstituteProps());

      article.markForRetry();

      expect(article.status.isPending()).toBe(true);
    });
  });
});

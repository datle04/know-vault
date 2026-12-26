import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type ArticleStatus = 'PENDING' | 'PROCESSING' | 'PROCESSED' | 'FAILED';

// Types - match backend response shape
export interface Article {
  id: string;
  userId: string;
  url: string;
  urlHash: string;
  title: string;
  author: string | null;
  siteName: string | null;
  status: ArticleStatus;
  savedAt: string;
  processedAt: string | null;
  wordCount: number;
  readingTimeMin: number;
  language: string;
  aiCost: number;
  /** The provider's own message from the last failed run. Null once a run succeeds. */
  processingError: string | null;
}

interface ArticleFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: ArticleStatus;
}

export interface Highlight {
  id: string;
  articleId: string;
  startPos: number;
  endPos: number;
  text: string;
  color: string;
  createdAt: string;
}

/** GET /articles/:id adds the full text and the user's highlights. */
export interface ArticleDetail extends Article {
  content: string;
  highlights: Highlight[];
}

interface ArticleListResponse {
  articles: Article[];
  /** Absent for a search: fusion scores every embedded article, so there is no total (ADR-0018). */
  total?: number;
  hasMore: boolean;
  page: number;
  limit: number;
}

interface ArticleFilters {
  page?: number;
  limit?: number;
  search?: string;
}

interface SaveArticlePayload {
  url: string;
  title?: string;
  content: string;
  author?: string;
  siteName?: string;
}

export function useArticles(filters: ArticleFilters = {}) {
  return useQuery<ArticleListResponse>({
    queryKey: ['articles', filters],
    queryFn: () =>
      api.get<ArticleListResponse>('/articles', { params: filters }).then((r) => r.data),
    staleTime: 30_000,
    refetchInterval: (query) => {
      const articles = query.state.data?.articles ?? [];
      const hasInProgress = articles.some(
        (a) => a.status === 'PENDING' || a.status === 'PROCESSING',
      );
      return hasInProgress ? 5000 : false;
    },
  });
}

export function useArticle(id: string | undefined) {
  return useQuery<ArticleDetail>({
    queryKey: ['articles', id],
    queryFn: () => api.get<ArticleDetail>(`/articles/${id}`).then((r) => r.data),
    enabled: !!id,
  });
}

export function useSaveArticle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: SaveArticlePayload) =>
      api.post<Article>('/articles', payload).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['articles'] });
    },
  });
}

export function useReprocessArticle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/articles/${id}/reprocess`).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['articles'] });
    },
  });
}

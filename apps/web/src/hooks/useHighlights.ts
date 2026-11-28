import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Highlight } from './useArticles';

export interface CreateHighlightPayload {
  startPos: number;
  endPos: number;
  text: string;
  color?: string;
}

export function useCreateHighlight(articleId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateHighlightPayload) =>
      api.post<Highlight>(`/articles/${articleId}/highlights`, payload).then((r) => r.data),
    // The article detail carries the highlights, so it is what goes stale.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['articles', articleId] }),
  });
}

export function useDeleteHighlight(articleId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete(`/highlights/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['articles', articleId] });
      // The note survives with highlightId nulled, so its list is stale too.
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

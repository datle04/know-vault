import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface Note {
  id: string;
  content: string;
  articleId: string | null;
  articleTitle: string | null;
  highlightId: string | null;
  concepts: { id: string; name: string; source: string }[];
  createdAt: string;
  updatedAt: string;
}

interface NoteListResponse {
  notes: Note[];
  total: number;
}

interface NoteFilters {
  articleId?: string;
  conceptId?: string;
}

export interface CreateNotePayload {
  content: string;
  articleId?: string;
  highlightId?: string;
  conceptIds?: string[];
}

export interface UpdateNotePayload {
  id: string;
  content?: string;
  /** The complete concept set. Omit it to leave tags untouched. */
  conceptIds?: string[];
}

export function useNotes(filters: NoteFilters = {}) {
  return useQuery<NoteListResponse>({
    queryKey: ['notes', filters],
    queryFn: () => api.get<NoteListResponse>('/notes', { params: filters }).then((r) => r.data),
    staleTime: 30_000,
  });
}

export function useCreateNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateNotePayload) =>
      api.post<Note>('/notes', payload).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notes'] }),
  });
}

export function useUpdateNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: UpdateNotePayload) =>
      api.patch<Note>(`/notes/${id}`, payload).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notes'] }),
  });
}

export function useDeleteNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/notes/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notes'] }),
  });
}

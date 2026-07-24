import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface ConceptSummary {
  id: string;
  name: string;
  description: string | null;
  customColor: string | null;
  articleCount: number;
}

interface ConceptListResponse {
  concepts: ConceptSummary[];
  total: number;
}

export interface ConceptDetail extends ConceptSummary {
  articles: { id: string; title: string; savedAt: string }[];
}

export interface RelatedConcept {
  id: string;
  name: string;
  relation: string;
  strength: number;
  source: 'CO_OCCURENCE' | 'USER_CREATED' | 'VECTOR';
}

export function useConcepts(search: string | undefined) {
  return useQuery<ConceptListResponse>({
    queryKey: ['concepts', { search: search ?? '' }],
    queryFn: () =>
      api
        .get<ConceptListResponse>('/concepts', {
          params: search ? { search } : {},
        })
        .then((r) => r.data),
    staleTime: 30_000,
  });
}

export function useConcept(id: string | undefined) {
  return useQuery<ConceptDetail>({
    queryKey: ['concepts', id],
    queryFn: () => api.get<ConceptDetail>(`/concepts/${id}`).then((r) => r.data),
    enabled: !!id,
  });
}

export function useConceptRelated(id: string) {
  return useQuery<{ related: RelatedConcept[]; count: number }>({
    queryKey: ['concepts', id, 'related'],
    queryFn: () =>
      api
        .get<{ related: RelatedConcept[]; count: number }>(`concepts/${id}/related`)
        .then((r) => r.data),
    enabled: !!id,
  });
}

export function useConceptSimilar(id: string) {
  return useQuery<{ similar: RelatedConcept[]; count: number }>({
    queryKey: ['concepts', id, 'similar'],
    queryFn: () =>
      api
        .get<{ similar: RelatedConcept[]; count: number }>(`/concepts/${id}/similar`)
        .then((r) => r.data),
    enabled: !!id,
  });
}

export interface GraphNode {
  id: string;
  name: string;
  customColor: string | null;
  articleCount: number;
}

export interface GraphEdge {
  sourceId: string;
  targetId: string;
  relation: string;
  strength: number;
  source: 'CO_OCCURRENCE' | 'USER_CREATED' | 'VECTOR';
}

export interface ConceptGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function useConceptGraph() {
  return useQuery<ConceptGraphData>({
    queryKey: ['concepts', 'graphs'],
    queryFn: () => api.get<ConceptGraphData>('/concepts/graph').then((r) => r.data),
    staleTime: 60_000,
  });
}

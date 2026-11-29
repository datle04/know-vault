import { ConceptLink } from './concept-link.entity.js';

export const CONCEPT_REPOSITORY = 'CONCEPT_REPOSITORY';

/** List projection — a concept plus how many articles reference it. */
export interface ConceptSummary {
  id: string;
  name: string;
  description: string | null;
  customColor: string | null;
  articleCount: number;
}

/** Detail projection — a concept plus the articles that mention it. */
export interface ConceptDetail extends ConceptSummary {
  articles: { id: string; title: string; savedAt: Date }[];
}

/** A neighbour in the graph, with where the edge came from. */
export interface RelatedConcept {
  id: string;
  name: string;
  relation: string;
  strength: number;
  /** CO_OCCURRENCE = derived at read time; USER_CREATED = a persisted link. */
  source: 'CO_OCCURRENCE' | 'USER_CREATED' | 'VECTOR';
}

/** A concept ranked against a query vector. similarity = 1 - cosine distance. */
export interface ConceptMatch {
  id: string;
  name: string;
  similarity: number;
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

export interface ConceptGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface IConceptRepository {
  findAllByUser(userId: string, search?: string): Promise<ConceptSummary[]>;
  findByIdForUser(id: string, userId: string): Promise<ConceptDetail | null>;

  /** Co-occurring neighbours (derived) merged with persisted user links. */
  findRelated(conceptId: string, userId: string): Promise<RelatedConcept[]>;
  findGraph(userId: string): Promise<ConceptGraph>;

  /** Semantic neighbours via pgvector cosine distance. Empty if not embedded yet. */
  findSimilar(
    conceptId: string,
    userId: string,
    limit?: number,
  ): Promise<RelatedConcept[]>;

  /**
   * Concepts nearest a query vector, closest first, within the same distance
   * cutoff the graph uses. Scoped to one user; articleId narrows to that
   * article's concepts. Concepts without an embedding are invisible here.
   */
  findNearestToVector(
    embedding: number[],
    userId: string,
    options?: { articleId?: string; limit?: number },
  ): Promise<ConceptMatch[]>;

  /** Both concepts must belong to the user. Returns false if either does not. */
  saveLink(link: ConceptLink, userId: string): Promise<boolean>;
  deleteLink(
    sourceId: string,
    targetId: string,
    userId: string,
  ): Promise<boolean>;

  /**
   * Deletes the user's concepts that nothing references any more, returning how
   * many were removed.
   *
   * A concept is unreferenced when no article, question or note points at it and
   * it has no link to another concept that the user made or confirmed. AI-
   * suggested links do not count as liveness on purpose: without that rule, two
   * concepts the pipeline linked to each other would keep each other alive
   * forever, the way reference counting cannot collect a cycle.
   *
   * Scoped to one user: the sweep must never be able to reach another user's rows.
   */
  deleteOrphaned(userId: string): Promise<number>;
}

import { Injectable } from '@nestjs/common';
import {
  LinkSource,
  LinkRelation as PrismaLinkRelation,
  Prisma,
} from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  ConceptDetail,
  ConceptGraph,
  ConceptMatch,
  ConceptSummary,
  GraphEdge,
  IConceptRepository,
  RelatedConcept,
} from '../../domain/concept/concept.repository.js';
import { ConceptLink } from '../../domain/concept/concept-link.entity.js';
import { coOccurrenceStrength } from '../../domain/concept/co-occurrence.js';

/** Raw row shapes returned by the co-occurrence queries. */
interface NeighbourRow {
  id: string;
  name: string;
  shared: number;
}
interface EdgeRow {
  sourceId: string;
  targetId: string;
  shared: number;
}
interface VectorEdgeRow {
  sourceId: string;
  targetId: string;
  similarity: number;
}

const MAX_NEIGHBOURS = 20;
const MAX_GRAPH_EDGES = 500;
/** similarity >= 0.63 — the signal/noise gap observed in ADR-0010. */
const MAX_VECTOR_DISTANCE = 0.32;

/**
 * Link kinds that keep a concept alive. AI_SUGGESTED is absent deliberately —
 * see IConceptRepository.deleteOrphaned.
 */
const USER_INTENT_LINKS: LinkSource[] = ['USER_CREATED', 'USER_CONFIRMED'];

@Injectable()
export class PrismaConceptRepository implements IConceptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAllByUser(
    userId: string,
    search?: string,
  ): Promise<ConceptSummary[]> {
    const concepts = await this.prisma.concept.findMany({
      where: {
        userId,
        ...(search
          ? { name: { contains: search, mode: 'insensitive' as const } }
          : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        description: true,
        customColor: true,
        _count: { select: { articles: true } },
      },
    });

    return concepts.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      customColor: c.customColor,
      articleCount: c._count.articles,
    }));
  }

  async findByIdForUser(
    id: string,
    userId: string,
  ): Promise<ConceptDetail | null> {
    const concept = await this.prisma.concept.findFirst({
      where: { id, userId },
      select: {
        id: true,
        name: true,
        description: true,
        customColor: true,
        articles: {
          select: {
            article: { select: { id: true, title: true, savedAt: true } },
          },
          orderBy: { article: { savedAt: 'desc' } },
        },
      },
    });
    if (!concept) return null;

    return {
      id: concept.id,
      name: concept.name,
      description: concept.description,
      customColor: concept.customColor,
      articleCount: concept.articles.length,
      articles: concept.articles.map((ac) => ac.article),
    };
  }

  async findRelated(
    conceptId: string,
    userId: string,
  ): Promise<RelatedConcept[]> {
    // Co-occurrence: concepts appearing in the same articles as this one.
    // Derived at read time — never persisted (ADR-0009).
    const neighbours = await this.prisma.$queryRaw<NeighbourRow[]>`
      SELECT c.id, c.name, COUNT(*)::int AS shared
      FROM "ArticleConcept" self_ac
      JOIN "Concept" self_c
        ON self_c.id = self_ac."conceptId" AND self_c."userId" = ${userId}
      JOIN "ArticleConcept" other_ac
        ON other_ac."articleId" = self_ac."articleId"
       AND other_ac."conceptId" <> self_ac."conceptId"
      JOIN "Concept" c
        ON c.id = other_ac."conceptId" AND c."userId" = ${userId}
      WHERE self_ac."conceptId" = ${conceptId}
      GROUP BY c.id, c.name
      ORDER BY shared DESC
      LIMIT ${MAX_NEIGHBOURS}
    `;

    const derived: RelatedConcept[] = neighbours.map((n) => ({
      id: n.id,
      name: n.name,
      relation: 'RELATED',
      strength: coOccurrenceStrength(n.shared),
      source: 'CO_OCCURRENCE',
    }));

    // Persisted user-created links (ownership via the source relation).
    const links = await this.prisma.conceptLink.findMany({
      where: { sourceId: conceptId, source: { userId } },
      select: {
        targetId: true,
        relation: true,
        strength: true,
        target: { select: { name: true } },
      },
    });

    const manual: RelatedConcept[] = links.map((l) => ({
      id: l.targetId,
      name: l.target.name,
      relation: l.relation,
      strength: l.strength,
      source: 'USER_CREATED',
    }));

    // A user link is an explicit statement — it wins over a derived edge.
    const manualIds = new Set(manual.map((m) => m.id));
    return [...manual, ...derived.filter((d) => !manualIds.has(d.id))];
  }

  async findGraph(userId: string): Promise<ConceptGraph> {
    const concepts = await this.prisma.concept.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        customColor: true,
        _count: { select: { articles: true } },
      },
    });

    const nodes = concepts.map((c) => ({
      id: c.id,
      name: c.name,
      customColor: c.customColor,
      articleCount: c._count.articles,
    }));

    // `ac1.conceptId < ac2.conceptId` both removes self-pairs and de-duplicates
    // A-B / B-A into a single undirected edge.
    const edgeRows = await this.prisma.$queryRaw<EdgeRow[]>`
      SELECT ac1."conceptId" AS "sourceId",
             ac2."conceptId" AS "targetId",
             COUNT(*)::int   AS shared
      FROM "ArticleConcept" ac1
      JOIN "ArticleConcept" ac2
        ON ac2."articleId" = ac1."articleId"
       AND ac1."conceptId" < ac2."conceptId"
      JOIN "Concept" c1 ON c1.id = ac1."conceptId" AND c1."userId" = ${userId}
      JOIN "Concept" c2 ON c2.id = ac2."conceptId" AND c2."userId" = ${userId}
      GROUP BY ac1."conceptId", ac2."conceptId"
      ORDER BY shared DESC
      LIMIT ${MAX_GRAPH_EDGES}
    `;

    const derivedEdges: GraphEdge[] = edgeRows.map((e) => ({
      sourceId: e.sourceId,
      targetId: e.targetId,
      relation: 'RELATED',
      strength: coOccurrenceStrength(e.shared),
      source: 'CO_OCCURRENCE',
    }));

    const links = await this.prisma.conceptLink.findMany({
      where: { source: { userId } },
      select: {
        sourceId: true,
        targetId: true,
        relation: true,
        strength: true,
      },
    });

    const manualEdges: GraphEdge[] = links.map((l) => ({
      sourceId: l.sourceId,
      targetId: l.targetId,
      relation: l.relation,
      strength: l.strength,
      source: 'USER_CREATED',
    }));

    const manualPairs = new Set(
      manualEdges.map((e) => this.pairKey(e.sourceId, e.targetId)),
    );

    // Semantic edges the co-occurrence signal cannot see. Only pairs with no
    // existing edge are added, so every VECTOR edge on the graph is something
    // co-occurrence missed (see ADR-0010).
    const vectorRows = await this.prisma.$queryRaw<VectorEdgeRow[]>`
      SELECT c1.id AS "sourceId",
             c2.id AS "targetId",
             (1 - (c1.embedding <=> c2.embedding)) AS similarity
      FROM "Concept" c1
      JOIN "Concept" c2
        ON c1.id < c2.id AND c2."userId" = ${userId}
      WHERE c1."userId" = ${userId}
        AND c1.embedding IS NOT NULL
        AND c2.embedding IS NOT NULL
        AND (c1.embedding <=> c2.embedding) <= ${MAX_VECTOR_DISTANCE}
      ORDER BY (c1.embedding <=> c2.embedding) ASC
      LIMIT ${MAX_GRAPH_EDGES}
    `;

    const connectedPairs = new Set([
      ...manualEdges.map((e) => this.pairKey(e.sourceId, e.targetId)),
      ...derivedEdges.map((e) => this.pairKey(e.sourceId, e.targetId)),
    ]);

    const semanticEdges: GraphEdge[] = vectorRows
      .filter((r) => !connectedPairs.has(this.pairKey(r.sourceId, r.targetId)))
      .map((r) => ({
        sourceId: r.sourceId,
        targetId: r.targetId,
        relation: 'RELATED',
        strength: r.similarity,
        source: 'VECTOR' as const,
      }));

    return {
      nodes,
      edges: [
        ...manualEdges,
        ...derivedEdges.filter(
          (e) => !manualPairs.has(this.pairKey(e.sourceId, e.targetId)),
        ),
        ...semanticEdges,
      ],
    };
  }

  async findSimilar(
    conceptId: string,
    userId: string,
    limit: number = MAX_NEIGHBOURS,
  ): Promise<RelatedConcept[]> {
    // `<=>` is pgvector cosine distance (0 = identical). similarity = 1 - distance.
    // The CROSS JOIN pins the target's embedding; if the target has none, the
    // `target.embedding IS NOT NULL` guard yields zero rows (auto-skip).
    const rows = await this.prisma.$queryRaw<
      { id: string; name: string; similarity: number }[]
    >`
      SELECT c.id, c.name,
             1 - (c.embedding <=> target.embedding) AS similarity
      FROM "Concept" c
      CROSS JOIN (
        SELECT embedding FROM "Concept"
        WHERE id = ${conceptId} AND "userId" = ${userId}
      ) target
      WHERE c."userId" = ${userId}
        AND c.id <> ${conceptId}
        AND c.embedding IS NOT NULL
        AND target.embedding IS NOT NULL
      ORDER BY c.embedding <=> target.embedding
      LIMIT ${limit}
    `;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      relation: 'RELATED',
      strength: r.similarity,
      source: 'VECTOR',
    }));
  }

  async findNearestToVector(
    embedding: number[],
    userId: string,
    options: { articleId?: string; limit?: number } = {},
  ): Promise<ConceptMatch[]> {
    const vector = `[${embedding.join(',')}]`;

    // EXISTS rather than a join: a filter must not be able to duplicate a row.
    const scope = options.articleId
      ? Prisma.sql`AND EXISTS (
            SELECT 1 FROM "ArticleConcept" ac
            WHERE ac."conceptId" = c.id AND ac."articleId" = ${options.articleId}
          )`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<
      { id: string; name: string; similarity: number }[]
    >`
      SELECT c.id, c.name,
             1 - (c.embedding <=> ${vector}::vector) AS similarity
      FROM "Concept" c
      WHERE c."userId" = ${userId}
        AND c.embedding IS NOT NULL
        AND (c.embedding <=> ${vector}::vector) <= ${MAX_VECTOR_DISTANCE}
        ${scope}
      ORDER BY c.embedding <=> ${vector}::vector
      LIMIT ${options.limit ?? MAX_NEIGHBOURS}
    `;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      similarity: r.similarity,
    }));
  }

  async saveLink(link: ConceptLink, userId: string): Promise<boolean> {
    const owned = await this.prisma.concept.count({
      where: { userId, id: { in: [link.sourceId, link.targetId] } },
    });
    if (owned !== 2) return false;

    const relation = link.relation.toString() as PrismaLinkRelation;

    await this.prisma.conceptLink.upsert({
      where: {
        sourceId_targetId_relation: {
          sourceId: link.sourceId,
          targetId: link.targetId,
          relation,
        },
      },
      update: { strength: link.strength },
      create: {
        sourceId: link.sourceId,
        targetId: link.targetId,
        relation,
        strength: link.strength,
        source_type: 'USER_CREATED',
      },
    });

    return true;
  }

  async deleteLink(
    sourceId: string,
    targetId: string,
    userId: string,
  ): Promise<boolean> {
    const result = await this.prisma.conceptLink.deleteMany({
      where: { sourceId, targetId, source: { userId } },
    });
    return result.count > 0;
  }

  /** Order-independent key so A-B and B-A collapse to the same pair. */
  private pairKey(a: string, b: string): string {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }

  async deleteOrphaned(userId: string): Promise<number> {
    const { count } = await this.prisma.concept.deleteMany({
      where: {
        userId,
        articles: { none: {} },
        questions: { none: {} },
        noteLinks: { none: {} },
        outgoingLinks: { none: { source_type: { in: USER_INTENT_LINKS } } },
        incomingLinks: { none: { source_type: { in: USER_INTENT_LINKS } } },
      },
    });
    return count;
  }
}

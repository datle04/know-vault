import { LinkRelation } from './link-relation.vo.js';

export interface CreateConceptLinkProps {
  sourceId: string;
  targetId: string;
  relation: LinkRelation;
  strength?: number;
}

/**
 * A user-created edge between two concepts.
 *
 * Co-occurrence edges are NOT modelled here — they are derived at read time
 * from ArticleConcept and never persisted (see ADR-0009).
 */
export class ConceptLink {
  private constructor(
    readonly sourceId: string,
    readonly targetId: string,
    readonly relation: LinkRelation,
    readonly strength: number,
  ) {}

  static create(props: CreateConceptLinkProps): ConceptLink {
    if (props.sourceId === props.targetId) {
      throw new Error('A concept cannot be linked to itself');
    }

    const strength = props.strength ?? 0.5;
    if (strength < 0 || strength > 1) {
      throw new Error(
        `Link strength must be within [0, 1], received ${strength}`,
      );
    }

    return new ConceptLink(
      props.sourceId,
      props.targetId,
      props.relation,
      strength,
    );
  }
}

import { describe, it, expect } from 'vitest';
import { ConceptLink } from './concept-link.entity.js';
import { LinkRelation } from './link-relation.vo.js';

describe('ConceptLink', () => {
  it('creats a link with a default strength of 0.5', () => {
    const link = ConceptLink.create({
      sourceId: 'a',
      targetId: 'b',
      relation: LinkRelation.RELATED,
    });
    expect(link.strength).toBe(0.5);
    expect(link.relation.toString()).toBe('RELATED');
  });

  it('rejects a self-link', () => {
    expect(() =>
      ConceptLink.create({
        sourceId: 'a',
        targetId: 'a',
        relation: LinkRelation.RELATED,
      }),
    ).toThrow(/itself/);
  });

  it('rejects a strength outside [0, 1]', () => {
    expect(() =>
      ConceptLink.create({
        sourceId: 'a',
        targetId: 'b',
        relation: LinkRelation.RELATED,
        strength: 1.5,
      }),
    ).toThrow(/strength/);
  });
});

describe('LinkRelation', () => {
  it('parse a valid relation', () => {
    expect(LinkRelation.from('PREREQUISITE').toString()).toBe('PREREQUISITE');
  });

  it('throws on an unknown relation', () => {
    expect(() => LinkRelation.from('NONSENSE')).toThrow(
      /Invalid link relation/,
    );
  });

  it('knows which relations are directional', () => {
    expect(LinkRelation.PREREQUISITE.isDirectional()).toBe(true);
    expect(LinkRelation.RELATED.isDirectional()).toBe(false);
  });
});

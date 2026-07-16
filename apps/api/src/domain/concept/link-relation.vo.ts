export type LinkRelationValue =
  | 'RELATED'
  | 'PREREQUISITE'
  | 'EXAMPLE_OF'
  | 'CONTRADICTS'
  | 'EXTENDS';

export class LinkRelation {
  private constructor(private readonly value: LinkRelationValue) {}

  static RELATED = new LinkRelation('RELATED');
  static PREREQUISITE = new LinkRelation('PREREQUISITE');
  static EXAMPLE_OF = new LinkRelation('EXAMPLE_OF');
  static CONTRADICTS = new LinkRelation('CONTRADICTS');
  static EXTENDS = new LinkRelation('EXTENDS');

  static from(value: string): LinkRelation {
    const valid: LinkRelationValue[] = [
      'RELATED',
      'PREREQUISITE',
      'EXAMPLE_OF',
      'CONTRADICTS',
      'EXTENDS',
    ];

    if (!valid.includes(value as LinkRelationValue)) {
      throw new Error(`Invalid link relation: ${value}`);
    }

    return new LinkRelation(value as LinkRelationValue);
  }

  /** PREREQUISITE / EXAMPLE_OF / EXTENDS are directional; RELATED and CONTRADICTS are not. */
  isDirectional(): boolean {
    return (
      this.value === 'PREREQUISITE' ||
      this.value === 'EXAMPLE_OF' ||
      this.value === 'EXTENDS'
    );
  }

  toString(): string {
    return this.value;
  }
}

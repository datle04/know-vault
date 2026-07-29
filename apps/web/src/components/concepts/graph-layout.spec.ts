import { describe, it, expect } from 'vitest';
import {
  edgeStyle,
  circularPosition,
  CO_OCCURRENCE_COLOR,
  VECTOR_COLOR,
  USER_COLOR,
} from './graph-layout';
import type { GraphEdge } from '@/hooks/useConcepts';

const edge = (source: GraphEdge['source'], strength: number): GraphEdge => ({
  sourceId: 'a',
  targetId: 'b',
  relation: 'RELATED',
  strength,
  source,
});

describe('edgeStyle', () => {
  it('renders co-occurence as a solid grey line', () => {
    const s = edgeStyle(edge('CO_OCCURRENCE', 0.5));
    expect(s.stroke).toBe(CO_OCCURRENCE_COLOR);
    expect(s.strokeDasharray).toBeUndefined();
  });

  it('renders vector edges dashed and purple', () => {
    const s = edgeStyle(edge('VECTOR', 0.5));
    expect(s.stroke).toBe(VECTOR_COLOR);
    expect(s.strokeDasharray).toBe('6 4');
  });

  it('renders user links thicker than derived edges of equal strength', () => {
    const user = edgeStyle(edge('USER_CREATED', 0.5));
    const derived = edgeStyle(edge('CO_OCCURRENCE', 0.5));
    expect(user.stroke).toBe(USER_COLOR);
    expect(user.strokeWidth).toBeGreaterThan(derived.strokeWidth);
  });

  it('scales width with strength', () => {
    expect(edgeStyle(edge('VECTOR', 1)).strokeWidth).toBeGreaterThan(
      edgeStyle(edge('VECTOR', 0)).strokeWidth,
    );
  });
});

describe('circularPosition', () => {
  const radius = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

  it('places the first node on the positive x-axis', () => {
    const p = circularPosition(0, 4);
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeCloseTo(0);
  });

  it('spreads nodes around a circle equal radius', () => {
    const r0 = radius(circularPosition(0, 4));
    const r1 = radius(circularPosition(1, 4));
    const r2 = radius(circularPosition(2, 4));
    expect(r1).toBeCloseTo(r0);
    expect(r2).toBeCloseTo(r0);
  });

  it('does not divide by zero when total is 0', () => {
    const p = circularPosition(0, 0);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
  });
});

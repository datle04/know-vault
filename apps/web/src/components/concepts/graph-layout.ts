import type { GraphEdge } from '@/hooks/useConcepts';

export const FALLBACK_COLOR = '#94a3b8';
export const CO_OCCURRENCE_COLOR = '#94a3b8';
export const VECTOR_COLOR = '#a855f7';
export const USER_COLOR = '#2563eb';

export interface EdgeStyle {
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
}

/** Edge appearance encodes its signal; width scales with strength. */
export function edgeStyle(edge: GraphEdge): EdgeStyle {
  const width = 1 + edge.strength * 2;
  switch (edge.source) {
    case 'USER_CREATED':
      return { stroke: USER_COLOR, strokeWidth: width + 1 };
    case 'VECTOR':
      return {
        stroke: VECTOR_COLOR,
        strokeWidth: width,
        strokeDasharray: '6 4',
      };
    default:
      return { stroke: CO_OCCURRENCE_COLOR, strokeWidth: width };
  }
}

/** Evenly place a node on a circle. Radius grows with node count. */
export function circularPosition(index: number, total: number) {
  const radius = Math.max(180, total * 28);
  const angle = (index / Math.max(total, 1)) * 2 * Math.PI;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

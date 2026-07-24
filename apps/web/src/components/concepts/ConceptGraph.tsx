'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ReactFlow, Background, Controls, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { ConceptGraphData, GraphEdge } from '@/hooks/useConcepts';

interface ConceptGraphProps {
  data: ConceptGraphData;
}

const FALLBACK_COLOR = '#94a3b8';
const CO_OCCURRENCE_COLOR = '#94a3b8';
const VECTOR_COLOR = '#a855f7';
const USER_COLOR = '#2563eb';

/**
 * Edge appearance encodes the signal it came from, so the source of a
 * connection is readable at a glance. Width scales with strength.
 */
function edgeStyle(edge: GraphEdge) {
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

/**
 * React Flow renders nodes where you put them — it has no built-in layout.
 * The API returns relationships only, so we compute positions here. A circle
 * is deliberately the simplest readable layout (no physics simulation).
 */
function circularPosition(index: number, total: number) {
  const radius = Math.max(180, total * 28);
  const angle = (index / Math.max(total, 1)) * 2 * Math.PI;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

export function ConceptGraph({ data }: ConceptGraphProps) {
  const t = useTranslations('concepts');
  const router = useRouter();

  const [hiddenSources, setHiddenSources] = useState<Set<GraphEdge['source']>>(new Set());

  const toggleSource = (source: GraphEdge['source']) =>
    setHiddenSources((prev) => {
      const next = new Set(prev);
      if (next.has(source)) {
        next.delete(source);
      } else {
        next.add(source);
      }
      return next;
    });

  const nodes = useMemo<Node[]>(
    () =>
      data.nodes.map((n, i) => ({
        id: n.id,
        position: circularPosition(i, data.nodes.length),
        data: { label: n.name },
        style: {
          borderColor: n.customColor ?? FALLBACK_COLOR,
          borderWidth: 2,
          borderRadius: 8,
          fontSize: 12,
          padding: 6,
        },
      })),
    [data.nodes],
  );

  const edges = useMemo<Edge[]>(
    () =>
      data.edges
        .filter((e) => !hiddenSources.has(e.source))
        .map((e, i) => ({
          id: `${e.sourceId}-${e.targetId}-${i}`,
          source: e.sourceId,
          target: e.targetId,
          style: edgeStyle(e),
        })),
    [data.edges, hiddenSources],
  );

  const presentSources = useMemo(() => new Set(data.edges.map((e) => e.source)), [data.edges]);

  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700">
      <div className="h-[70vh] w-full">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          colorMode="system"
          fitView
          onNodeClick={(_, node) => router.push(`/dashboard/concepts/${node.id}`)}
        >
          <Background />
          <Controls />
        </ReactFlow>
      </div>

      <div className="flex flex-wrap gap-4 border-t border-gray-200 px-3 py-2 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
        {presentSources.has('CO_OCCURRENCE') && (
          <LegendToggle
            color={CO_OCCURRENCE_COLOR}
            label={t('legendCoOccurrence')}
            active={!hiddenSources.has('CO_OCCURRENCE')}
            onClick={() => toggleSource('CO_OCCURRENCE')}
          />
        )}
        {presentSources.has('VECTOR') && (
          <LegendToggle
            color={VECTOR_COLOR}
            dashed
            label={t('legendVector')}
            active={!hiddenSources.has('VECTOR')}
            onClick={() => toggleSource('VECTOR')}
          />
        )}
        {presentSources.has('USER_CREATED') && (
          <LegendToggle
            color={USER_COLOR}
            label={t('legendUser')}
            active={!hiddenSources.has('USER_CREATED')}
            onClick={() => toggleSource('USER_CREATED')}
          />
        )}
      </div>
    </div>
  );
}

function LegendToggle({
  color,
  label,
  dashed,
  active,
  onClick,
}: {
  color: string;
  label: string;
  dashed?: boolean;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-opacity hover:bg-gray-100 dark:hover:bg-gray-700/50 ${
        active ? '' : 'opacity-40'
      }`}
    >
      <span
        className="inline-block h-0 w-6"
        style={{
          borderTopWidth: 2,
          borderTopStyle: dashed ? 'dashed' : 'solid',
          borderTopColor: color,
        }}
      />
      {label}
    </button>
  );
}

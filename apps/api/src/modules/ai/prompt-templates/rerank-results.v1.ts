import type { PromptTemplate } from './prompt.types.js';

export interface RerankCandidate {
  /** 1-based label. Opaque on purpose: an article id would leak the answer. */
  label: number;
  title: string;
  excerpt: string;
}

export interface RerankInput {
  query: string;
  candidates: readonly RerankCandidate[];
}

/** Labels best first. The caller checks it is a permutation of the input. */
export const rerankResultsV1: PromptTemplate<RerankInput, number[]> = {
  version: 'v1',
  description:
    'Reorders retrieved search results by relevance, returns candidate labels best first',
  systemPrompt: `You rerank search results for a developer's personal article library.
        Given a query and numbered candidates, order every candidate from most to least
        relevant to the query's information need.
        Judge whether the article answers the query, not whether it shares words with it.
        An article about a neighbouring topic that mentions the query terms is less
        relevant than one whose subject is the query itself.
        Return every label exactly once, no label twice, none omitted.
        Output ONLY valid JSON, no markdown.`,
  buildUserPrompt: ({ query, candidates }) => `
        Query:
        ${query}

        Candidates:
        ${candidates
          .map((c) => `[${c.label}] ${c.title}\n${c.excerpt}`)
          .join('\n\n')}

        Return JSON:
        { "order": [<labels, most relevant first, all ${candidates.length} of them>] }
    `,
  parseResponse: (raw: string): number[] => {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) {
      throw new Error(
        `Rerank returned no JSON object. Raw: ${raw.slice(0, 300)}`,
      );
    }
    const json = raw.slice(start, end + 1).replace(/,(\s*[}\]])/g, '$1');
    const parsed = JSON.parse(json) as { order?: unknown };

    if (!Array.isArray(parsed.order)) {
      throw new Error('Rerank returned no "order" array');
    }
    return parsed.order.map((value) => Number(value));
  },
};

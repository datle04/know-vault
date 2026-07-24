'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useConceptGraph } from '@/hooks/useConcepts';
import { ConceptGraph } from '@/components/concepts/ConceptGraph';

export default function ConceptGraphPage() {
  const t = useTranslations('concepts');
  const { data, isLoading, isError } = useConceptGraph();

  return (
    <div className="mx-auto max-w-6xl p-6">
      <Link
        href="/dashboard/concepts"
        className="text-sm text-blue-600 hover:underline dark:text-blue-400"
      >
        ← {t('backToList')}
      </Link>

      <h1 className="mt-3 text-xl font-bold text-gray-900 dark:text-gray-100">{t('graphTitle')}</h1>

      {isLoading && <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">{t('loading')}</p>}
      {isError && <p className="mt-6 text-sm text-red-600 dark:text-red-400">{t('error')}</p>}
      {!isLoading && !isError && (data?.nodes.length ?? 0) === 0 && (
        <p className="mt-6 text-sm text-gray-600 dark:text-gray-300">{t('graphEmpty')}</p>
      )}

      {data && data.nodes.length > 0 && (
        <div className="mt-4">
          <ConceptGraph data={data} />
        </div>
      )}
    </div>
  );
}

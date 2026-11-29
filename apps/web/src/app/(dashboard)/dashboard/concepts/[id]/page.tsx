'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useConcept, useConceptRelated, useConceptSimilar } from '@/hooks/useConcepts';
import { ConnectionList } from '@/components/concepts/ConnectionList';

export default function ConceptDetailPage() {
  const t = useTranslations('concepts');
  const { id } = useParams<{ id: string }>();

  const concept = useConcept(id);
  const related = useConceptRelated(id);
  const similar = useConceptSimilar(id);

  if (concept.isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-6 text-sm text-gray-500 dark:text-gray-400">
        {t('loading')}
      </div>
    );
  }
  if (concept.isError || !concept.data) {
    return (
      <div className="mx-auto max-w-4xl p-6 text-sm text-red-600 dark:text-red-400">
        {t('error')}
      </div>
    );
  }

  const c = concept.data;

  return (
    <div className="mx-auto max-w-4xl p-6">
      <Link
        href="/dashboard/concepts"
        className="text-sm text-blue-600 hover:underline dark:text-blue-400"
      >
        ← {t('backToList')}
      </Link>

      <div className="mt-3 flex items-center gap-3">
        <span
          className="h-3 w-3 rounded-full"
          style={{ backgroundColor: c.customColor ?? '#94a3b8' }}
        />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{c.name}</h1>
      </div>

      {c.description && <p className="mt-3 text-gray-600 dark:text-gray-300">{c.description}</p>}

      <Link
        href={`/dashboard/notes?conceptId=${c.id}`}
        className="mt-3 inline-block text-sm text-blue-600 hover:underline dark:text-blue-400"
      >
        {t('notesLink')} →
      </Link>

      {c.articles.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('articlesSection')}
          </h2>
          <ul className="mt-2 space-y-1">
            {c.articles.map((a) => (
              <li key={a.id} className="text-sm">
                <Link
                  href={`/dashboard/articles/${a.id}`}
                  className="text-gray-700 hover:underline dark:text-gray-300"
                >
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* A vs B: co-occurrence vs vector similarity, side by side */}
      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <ConnectionList
          title={t('relatedTitle')}
          hint={t('relatedHint')}
          items={related.data?.related ?? []}
          isLoading={related.isLoading}
          isError={related.isError}
        />
        <ConnectionList
          title={t('similarTitle')}
          hint={t('similarHint')}
          items={similar.data?.similar ?? []}
          isLoading={similar.isLoading}
          isError={similar.isError}
        />
      </div>
    </div>
  );
}

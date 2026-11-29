// What a page shows until its module is built: what it will hold, and that it's on the plan.
import { Construction } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PageKey } from '../components/layout/nav.ts';

export default function ModulePage({ page }: { page: PageKey }) {
  const { t } = useTranslation();
  const name = t(`platform.modules.${page}.title`);

  return (
    <section className="card placeholder" aria-labelledby="placeholder-title">
      <span className="placeholder-chip" aria-hidden="true">
        <Construction className="size-6" />
      </span>
      <div>
        <h2 id="placeholder-title" className="placeholder-title">
          {t('platform.placeholder.title')}
        </h2>
        <p className="placeholder-body">{t('platform.placeholder.body', { module: name })}</p>
      </div>
    </section>
  );
}

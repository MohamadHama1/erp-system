// Shown inside the shell for any address the app doesn't know.
import { SearchX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

export default function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <section className="card placeholder" aria-labelledby="not-found-title">
      <span className="placeholder-chip" aria-hidden="true">
        <SearchX className="size-6" />
      </span>
      <div>
        <h2 id="not-found-title" className="placeholder-title">
          {t('platform.notFound.title')}
        </h2>
        <p className="placeholder-body">{t('platform.notFound.body')}</p>
        <Link to="/" className="text-link">
          {t('platform.notFound.back')}
        </Link>
      </div>
    </section>
  );
}

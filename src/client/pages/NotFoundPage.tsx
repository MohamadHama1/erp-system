// Shown for any address the app doesn't know: inside the shell within a workspace, and on the public
// frame outside one.
import { SearchX } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { workspaceHome } from '../modules/identity/paths.ts';

export default function NotFoundPage() {
  const { t } = useTranslation();
  const { workspace } = useParams();
  const inShell = workspace !== undefined;
  // The shell's top bar has the page's h1 and sets the title; outside a workspace this page does.
  const Heading = inShell ? 'h2' : 'h1';
  useEffect(() => {
    if (!inShell) document.title = `${t('platform.notFound.title')} · ${t('platform.app.name')}`;
  }, [inShell, t]);

  return (
    <section className="card placeholder" aria-labelledby="not-found-title">
      <span className="placeholder-chip" aria-hidden="true">
        <SearchX className="size-6" />
      </span>
      <div>
        <Heading id="not-found-title" className="placeholder-title">
          {t('platform.notFound.title')}
        </Heading>
        <p className="placeholder-body">{t('platform.notFound.body')}</p>
        {!inShell ? (
          <Link to="/login" className="text-link">
            {t('platform.notFound.toSignIn')}
          </Link>
        ) : (
          <Link to={workspaceHome(workspace)} className="text-link">
            {t('platform.notFound.back')}
          </Link>
        )}
      </div>
    </section>
  );
}

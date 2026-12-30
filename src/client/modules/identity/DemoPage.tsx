// "Try the demo" at /demo (SPEC-website §9, T24d): what the demo is, and Sweden or Germany. Starting
// it makes a company of the visitor's own and signs them in as its Owner, so the next page is that
// company's dashboard. A demo that ended, or was signed out of, leads back here: nobody can sign in
// to one again.
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import type { DemoBody } from '../../../shared/identity/demo.ts';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage, usePreferences } from '../../lib/PreferencesProvider.tsx';
import { workspaceHome } from './paths.ts';
import { markSignedIn, signedInToCompany } from './session-marker.ts';
import type { LoginState } from './session.tsx';

const countries = ['SE', 'DE'] as const satisfies DemoBody['country'][];
const facts = ['fictional', 'own', 'deleted', 'personal'] as const;

export default function DemoPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const navigate = useNavigate();
  const { notice } = (useLocation().state ?? {}) as LoginState;
  const [country, setCountry] = useState<DemoBody['country']>(language === 'de' ? 'DE' : 'SE');
  const [problem, setProblem] = useState<'busy' | 'failed' | undefined>();
  const [starting, setStarting] = useState(false);
  const [signedIn] = useState(() => signedInToCompany(browserStorage()));

  useEffect(() => {
    document.title = `${t('identity.demo.title')} · ${t('platform.app.name')}`;
  }, [t]);

  async function start(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (starting) return;
    setProblem(undefined);
    setStarting(true);
    try {
      const { workspace } = await api.post<SessionInfo>('/api/demo', {
        country,
      } satisfies DemoBody);
      markSignedIn(browserStorage(), workspace.slug);
      void navigate(workspaceHome(workspace.slug), { replace: true });
    } catch (error) {
      setProblem(error instanceof ApiError && error.status === 429 ? 'busy' : 'failed');
      setStarting(false);
    }
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {t('identity.demo.title')}
      </h1>
      <p className="auth-intro">{t('identity.demo.intro')}</p>

      {(notice === 'ended' || notice === 'signedOut') && problem === undefined && (
        <p className="form-notice" role="status">
          {t(`identity.demo.notice.${notice}`)}
        </p>
      )}
      {problem !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.demo.${problem}`)}
        </p>
      )}

      <ul className="demo-facts">
        {facts.map((fact) => (
          <li key={fact}>{t(`identity.demo.facts.${fact}`)}</li>
        ))}
      </ul>

      <form onSubmit={(event) => void start(event)}>
        <fieldset className="field demo-countries" disabled={starting}>
          <legend className="field-label">{t('identity.demo.country')}</legend>
          {countries.map((option) => (
            <label key={option} className="demo-country">
              <input
                type="radio"
                name={`${id}-country`}
                value={option}
                checked={country === option}
                onChange={() => setCountry(option)}
              />
              <span>{t(`identity.signup.countries.${option}`)}</span>
            </label>
          ))}
        </fieldset>
        {signedIn && <p className="field-hint demo-signed-in">{t('identity.demo.signedIn')}</p>}
        <button
          type="submit"
          className="button-primary demo-start"
          aria-disabled={starting || undefined}
        >
          {starting ? t('identity.demo.starting') : t('identity.demo.start')}
        </button>
        <p className="visually-hidden" role="status">
          {starting ? t('identity.demo.starting') : ''}
        </p>
      </form>
    </section>
  );
}

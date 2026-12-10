// Following the email link (SPEC-identity §6, T18). The token is in the #fragment, which is never
// sent to the server or a Referer; it's removed from the address bar at once and posted instead.
// The server signs the new Owner in (T19), and 2FA setup comes next (T20).
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage } from '../../lib/PreferencesProvider.tsx';
import { twoFactorSetupHref } from './paths.ts';
import { markSignedIn } from './session-marker.ts';

type State =
  | { kind: 'working' }
  | { kind: 'ready'; workspace: string; companyName: string }
  | { kind: 'invalid' }
  | { kind: 'taken' }
  | { kind: 'missing' }
  | { kind: 'failed' };

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export default function SignupVerifyPage() {
  const { t } = useTranslation();
  const id = useId();
  const [state, setState] = useState<State>({ kind: 'working' });
  const token = useRef<string | undefined>(undefined);
  const started = useRef(false);

  useEffect(() => {
    document.title = `${t('identity.verify.title')} · ${t('platform.app.name')}`;
  }, [t]);

  function confirm(): void {
    const value = token.current;
    if (value === undefined) {
      setState({ kind: 'missing' });
      return;
    }
    setState({ kind: 'working' });
    api
      .post<{ workspace: string; companyName: string }>('/api/signup/verify', { token: value })
      .then(({ workspace, companyName }) => {
        markSignedIn(browserStorage(), workspace);
        setState({ kind: 'ready', workspace, companyName });
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 410) setState({ kind: 'invalid' });
        else if (error instanceof ApiError && error.status === 409) setState({ kind: 'taken' });
        else setState({ kind: 'failed' });
      });
  }

  useEffect(() => {
    // Once only: in development React runs effects twice, and the link works once.
    if (started.current) return;
    started.current = true;
    const fragment = window.location.hash.slice(1);
    window.history.replaceState(null, '', window.location.pathname);
    token.current = tokenPattern.test(fragment) ? fragment : undefined;
    confirm(); // reads only refs and state setters, so running it once on mount is enough
  }, []);

  const startAgain = (
    <Link to="/signup" className="text-link">
      {t('identity.verify.startAgain')}
    </Link>
  );

  let title: string;
  let body: React.ReactNode;
  switch (state.kind) {
    case 'working':
      title = t('identity.verify.title');
      body = <p className="auth-intro">{t('identity.verify.working')}</p>;
      break;
    case 'ready':
      title = t('identity.verify.readyTitle');
      body = (
        <>
          <p className="auth-intro">
            {t('identity.verify.readyBody', {
              company: state.companyName,
              url: `${window.location.host}/c/${state.workspace}`,
            })}
          </p>
          <Link to={twoFactorSetupHref(state.workspace)} className="button-primary">
            {t('identity.verify.setUpTwoFactor')}
          </Link>
        </>
      );
      break;
    case 'invalid':
      title = t('identity.verify.invalidTitle');
      body = (
        <>
          <p className="auth-intro">{t('identity.verify.invalidBody')}</p>
          {startAgain}
        </>
      );
      break;
    case 'taken':
      title = t('identity.verify.takenTitle');
      body = (
        <>
          <p className="auth-intro">{t('identity.verify.takenBody')}</p>
          {startAgain}
        </>
      );
      break;
    case 'missing':
      title = t('identity.verify.invalidTitle');
      body = (
        <>
          <p className="auth-intro">{t('identity.verify.missingBody')}</p>
          {startAgain}
        </>
      );
      break;
    case 'failed':
      title = t('identity.verify.invalidTitle');
      body = (
        <>
          <p className="auth-intro">{t('identity.verify.failedBody')}</p>
          <button type="button" className="text-link" onClick={confirm}>
            {t('identity.verify.retry')}
          </button>
        </>
      );
      break;
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`} aria-live="polite">
      <h1 id={`${id}-title`} className="auth-title">
        {title}
      </h1>
      {body}
    </section>
  );
}

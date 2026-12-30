// The signed-in session for the workspace in the address (SPEC-identity §7). It's checked when the
// app opens, on every page change, and when the tab comes back into view. A session the server has
// ended (idle, open too long, account switched off, another workspace) lands on the login page
// with a message, not an error page. A session without 2FA goes to set it up first (§8, T20).
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { forgetEarly } from '../../lib/early.ts';
import { browserStorage } from '../../lib/PreferencesProvider.tsx';
import { isLoginPage, loginHref, twoFactorSetupHref, workspaceHome } from './paths.ts';
import { forgetSignedIn, takeSessionEnded } from './session-marker.ts';

/** What the login page (and 2FA setup) is told when the app sends someone there. */
export interface LoginState {
  /**
   * `codeExpired`: the 2FA step ended (too many wrong codes or too long). `companyDeleted`: the
   * Owner deleted the company (SPEC-privacy §7), shown on /login.
   */
  notice?: 'ended' | 'signedOut' | 'codeExpired' | 'companyDeleted';
  /** The page to return to after signing in again, or after setting up 2FA. */
  from?: string;
  /** The workspace's name, when step 1 already looked it up. */
  company?: { slug: string; name: string };
}

interface SessionValue {
  session: SessionInfo;
  /** Ends the session on the server, then goes to the login page. */
  signOut: () => Promise<void>;
  /** The server couldn't be reached to sign out, so the session may still be open. */
  signOutFailed: boolean;
  /**
   * Checks the session again now, as when something else found it ended (a 401 from the
   * notification count, T26): an ended session goes to the login page with a message.
   */
  recheck: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = use(SessionContext);
  if (value === null) throw new Error('useSession() is only available inside WorkspaceGate');
  return value;
}

/** When this is a demo company (SPEC-website §9.3): the moment it ends. Undefined anywhere else. */
export function useDemo(): { endsAt: string; recheck: () => void } | undefined {
  const value = use(SessionContext);
  const endsAt = value?.session.demoEndsAt;
  return value === null || endsAt === undefined ? undefined : { endsAt, recheck: value.recheck };
}

/**
 * For a page whose request found the session ended (a 401): goes to the login page with a message,
 * and comes back to this page after it. The gate below finds out on its own as well, so the login
 * page may be open already. It then stays as it is, or it would be the page to come back to.
 */
export function useSessionEnded(): () => void {
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  return useCallback(() => {
    const from = window.location.pathname;
    if (isLoginPage(workspace, from)) return;
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from } satisfies LoginState,
    });
  }, [navigate, workspace]);
}

/** Switching back to the tab checks again, but not more than once in this long. */
const recheckAfterMs = 5_000;

interface WorkspaceGateProps {
  children: ReactNode;
  /** True on 2FA setup itself, the one page a session without 2FA may open. */
  twoFactorSetup?: boolean;
}

export function WorkspaceGate({ children, twoFactorSetup = false }: WorkspaceGateProps) {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState<SessionInfo | undefined>();
  const [failed, setFailed] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const latest = useRef(0);
  const lastCheck = useRef(0);
  const sessionPath = `/api/c/${encodeURIComponent(workspace)}/session`;

  const toLogin = useCallback(
    (state: LoginState) => void navigate(loginHref(workspace), { replace: true, state }),
    [navigate, workspace],
  );

  const check = useCallback(() => {
    const run = ++latest.current;
    lastCheck.current = Date.now();
    api
      .get<SessionInfo>(sessionPath)
      .then((info) => {
        if (run !== latest.current) return;
        if (info.demoEndsAt !== undefined) {
          // A demo company's Owner has no 2FA, and can't set it up (SPEC-website §9.3).
          if (twoFactorSetup) void navigate(workspaceHome(workspace), { replace: true });
        } else if (!info.twoFactorEnabled && !twoFactorSetup) {
          forgetEarly();
          void navigate(twoFactorSetupHref(workspace), {
            replace: true,
            state: { from: window.location.pathname } satisfies LoginState,
          });
          return;
        }
        setSession(info);
        setFailed(false);
      })
      .catch((error: unknown) => {
        if (run !== latest.current) return;
        forgetEarly(); // asked for along with a session that isn't there
        if (error instanceof ApiError && error.status === 401) {
          const ended = takeSessionEnded(browserStorage(), workspace);
          const from = window.location.pathname;
          // A page's own request was faster (useSessionEnded).
          if (isLoginPage(workspace, from)) return;
          toLogin({ ...(ended ? { notice: 'ended' as const } : {}), from });
        } else {
          setFailed(true); // shown only while there's no session yet
        }
      });
  }, [sessionPath, workspace, toLogin, navigate, twoFactorSetup]);

  // On opening the app and on every page change.
  useEffect(check, [check, pathname]);

  // When the tab or window comes back into view, after someone may have been away a while.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheck.current >= recheckAfterMs) check();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [check]);

  const signOut = useCallback(async () => {
    setSignOutFailed(false);
    latest.current += 1; // a check still on its way no longer counts
    try {
      await api.delete(sessionPath);
    } catch (error) {
      // Already ended on the server: signed out all the same. Anything else, and the session may
      // still be open, so the page must say so rather than pretend.
      if (!(error instanceof ApiError && error.status === 401)) {
        setSignOutFailed(true);
        return;
      }
    }
    forgetSignedIn(browserStorage());
    toLogin({ notice: 'signedOut' });
  }, [sessionPath, toLogin]);

  const value = useMemo(
    () => (session === undefined ? null : { session, signOut, signOutFailed, recheck: check }),
    [session, signOut, signOutFailed, check],
  );

  if (value === null) {
    return (
      <div className="gate">
        {failed ? (
          <section className="card auth-card" aria-labelledby="gate-failed-title">
            <h1 id="gate-failed-title" className="auth-title">
              {t('identity.session.failedTitle')}
            </h1>
            <p className="auth-intro">{t('identity.session.failedBody')}</p>
            <button type="button" className="button-primary" onClick={check}>
              {t('identity.session.retry')}
            </button>
          </section>
        ) : (
          <p className="page-loading gate-loading" role="status">
            {t('platform.app.loading')}
          </p>
        )}
      </div>
    );
  }
  return <SessionContext value={value}>{children}</SessionContext>;
}

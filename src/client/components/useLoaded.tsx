// Loading what a page shows (staff T34, leave T35, projects T38, tasks T39, quotes T42), and what it says while it can't:
// loading, not there, or not reachable. A session that has ended goes to the login page, and comes
// back here after it.
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { ApiError, api } from '../lib/api.ts';
import { loginHref } from '../modules/identity/paths.ts';
import type { LoginState } from '../modules/identity/session.tsx';

type Load = 'loading' | 'ready' | 'gone' | 'failed';

export interface Loaded<T> {
  load: Load;
  data: T | undefined;
  /** What a save answered, or `gone` when it turned out not to be there any more. */
  set: (data: T) => void;
  /** Changes what's shown, from what it is at that moment. */
  update: (change: (data: T) => T) => void;
  gone: () => void;
  retry: () => void;
  sessionEnded: () => void;
}

/**
 * Loads what's at a path, or what a function finds, and again when either changes: a function has
 * to be the same one until then. `keep` leaves the old data there meanwhile.
 */
export function useLoaded<T>(
  source: string | (() => Promise<T>),
  { keep = false } = {},
): Loaded<T> {
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>('loading');
  const [data, setData] = useState<T | undefined>();
  const [attempt, setAttempt] = useState(0);

  const sessionEnded = useCallback(() => {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }, [navigate, workspace]);

  useEffect(() => {
    let current = true;
    setLoad('loading');
    if (!keep) setData(undefined);
    (typeof source === 'string' ? api.get<T>(source) : source())
      .then((found) => {
        if (!current) return;
        setData(found);
        setLoad('ready');
      })
      .catch((error: unknown) => {
        if (!current) return;
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 401) sessionEnded();
        // 422: an address that holds no ID at all.
        else setLoad(status === 404 || status === 422 ? 'gone' : 'failed');
      });
    return () => {
      current = false;
    };
  }, [source, keep, attempt, sessionEnded]);

  const set = useCallback((next: T) => {
    setData(next);
    setLoad('ready');
  }, []);
  const update = useCallback(
    (change: (data: T) => T) => setData((now) => (now === undefined ? now : change(now))),
    [],
  );
  const gone = useCallback(() => setLoad('gone'), []);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { load, data, set, update, gone, retry, sessionEnded };
}

/** The card a page shows instead of its content. */
export function Blocked({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="card members-blocked" aria-labelledby={id}>
      <h2 id={id} className="members-title">
        {title}
      </h2>
      <p className="members-intro">{text}</p>
      <div className="button-row">{children}</div>
    </section>
  );
}

/** What a page shows until it has its content, or when it can't have it. */
export function NotLoaded({
  load,
  retry,
  back,
  of = 'staff',
}: Pick<Loaded<unknown>, 'load' | 'retry'> & {
  back?: ReactNode;
  /** What it's loading, for the words. */
  of?: 'staff' | 'staff.leave' | 'projects' | 'tasks' | 'quotes';
}) {
  const { t } = useTranslation();
  if (load === 'failed') {
    return (
      <Blocked title={t(`${of}.failedTitle`)} text={t(`${of}.failed`)}>
        <button type="button" className="button-secondary" onClick={retry}>
          {t('identity.twoFactor.retry')}
        </button>
        {back}
      </Blocked>
    );
  }
  if (load === 'gone') {
    return (
      <Blocked title={t(`${of}.goneTitle`)} text={t(`${of}.gone`)}>
        {back}
      </Blocked>
    );
  }
  return (
    <p className="page-loading" role="status">
      {t(`${of}.loading`)}
    </p>
  );
}

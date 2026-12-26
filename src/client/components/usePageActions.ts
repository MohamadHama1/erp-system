// What the page of one thing does, whatever that is (SPEC-sales §16, SPEC-finance §14, T42, T50): load
// it, say once what was just done, ask before what can't be undone, and do one thing at a time.
// - A page that's behind changes nothing, and shows how it looks now instead.
// - The focus goes to what was said or asked, because the button that was pressed may be gone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ApiError, api } from '../lib/api.ts';
import { useLoaded } from './useLoaded.tsx';

interface Message<What extends string> {
  tone: 'notice' | 'alert';
  what: What | 'failed';
}

/** What the page before it leaves in the history: the list it came from, and what it just did. */
interface PageState {
  list?: unknown;
  done?: string;
}

/**
 * `What` is everything the page can say, `Doing` what it can be doing, and `Asked` what it asks about
 * first. `problems` turns the server's codes into what's said; any other is "something went wrong".
 */
export function usePageActions<
  Saved,
  What extends string,
  Doing extends string,
  Asked extends string,
>(path: string, problems: Partial<Record<string, What>>) {
  const navigate = useNavigate();
  const location = useLocation();
  const { list, done } = (location.state ?? {}) as PageState;
  const loaded = useLoaded<Saved>(path);
  const { data, load, set } = loaded;

  const [message, setMessage] = useState<Message<What> | undefined>();
  const [busy, setBusy] = useState<Doing | undefined>();
  const [asking, setAsking] = useState<Asked | undefined>();
  const messageBox = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLHeadingElement>(null);

  // What the page before did is said once: going back or reloading doesn't say it again. A copy
  // opens on this same page, so it's read from every move.
  useEffect(() => {
    if (done === undefined) return;
    setMessage({ tone: 'notice', what: done as What });
    void navigate(
      { search: location.search },
      { replace: true, state: (list === undefined ? {} : { list }) satisfies PageState },
    );
  }, [done, list, location.search, navigate]);

  // At once, or when what it's about has loaded.
  const isShown = data !== undefined && load === 'ready';
  useEffect(() => {
    if (isShown && message !== undefined) messageBox.current?.focus();
  }, [isShown, message]);

  // The question has the focus, whether it was asked from the menu or a button.
  useEffect(() => {
    if (asking !== undefined) question.current?.focus();
  }, [asking]);

  const say = useCallback((what: What) => setMessage({ tone: 'notice', what }), []);
  const sayProblem = (what: What | 'failed') => setMessage({ tone: 'alert', what });

  /** What went wrong with an action. A page that was behind shows how it looks now. */
  async function refused(error: unknown): Promise<void> {
    if (error instanceof ApiError && error.status === 401) return loaded.sessionEnded();
    if (error instanceof ApiError && error.status === 404) return loaded.gone();
    const what =
      error instanceof ApiError && error.code !== undefined ? problems[error.code] : undefined;
    if (what !== undefined) {
      try {
        set(await api.get<Saved>(path));
        return setMessage({ tone: 'alert', what });
      } catch {
        // It can't be shown either, so the action has simply failed.
      }
    }
    setMessage({ tone: 'alert', what: 'failed' });
  }

  /** Does something. What `work` gives back is still asked: it needs another answer first. */
  async function act(what: Doing, work: () => Promise<Asked | undefined>): Promise<void> {
    if (busy !== undefined) return;
    setMessage(undefined);
    setBusy(what);
    try {
      setAsking(await work());
    } catch (error) {
      setAsking(undefined);
      await refused(error);
    } finally {
      setBusy(undefined);
    }
  }

  return {
    ...loaded,
    message,
    messageBox,
    say,
    sayProblem,
    busy,
    act,
    asking,
    question,
    ask: (what: Asked) => {
      setMessage(undefined);
      setAsking(what);
    },
    stopAsking: () => setAsking(undefined),
  };
}

// A list that's searched, filtered and shown a page at a time (customers T32, quotes and invoices T42,
// expenses T50).
// - The filters and the page are in the address, so a list can be bookmarked and the back button works.
//   What's searched for isn't, since it's often a name (LOG-2): it stays in the history's own state.
// - The server searches, sorts and counts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ApiError } from '../lib/api.ts';
import { useSessionEnded } from '../modules/identity/session.tsx';

/** Long enough that a word being typed is one search, short enough to feel immediate. */
const searchDelayMs = 300;

/** What the history keeps for the list. */
interface SearchState {
  search?: string;
  /** Something was just deleted, for the list to say once. */
  deleted?: unknown;
}

/** Each function has to be the same one until something it needs changes. */
interface SearchedList<View, Found> {
  /** Asks the server for a page. */
  find: (view: View, search: string) => Promise<Found>;
  pageSize: number;
  /** Reads the address, and writes it. */
  viewOf: (query: string) => View;
  queryOf: (view: View) => string;
}

export function useSearchedList<View extends { page: number }, Found extends { total: number }>({
  find,
  pageSize,
  viewOf,
  queryOf,
}: SearchedList<View, Found>) {
  const navigate = useNavigate();
  const location = useLocation();
  const query = location.search;
  const view = useMemo(() => viewOf(query), [viewOf, query]);
  const { search = '', deleted } = (location.state ?? {}) as SearchState;

  const [found, setFound] = useState<Found | undefined>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [typed, setTyped] = useState(search);
  // What this page last searched for. Anything else in the history came from the back button.
  const searched = useRef(search);
  // Counts up with every list asked for, so a slow answer to an earlier one is dropped.
  const listNumber = useRef(0);
  const list = useRef<HTMLElement>(null);

  const sessionEnded = useSessionEnded();

  const show = useCallback(
    (next: View, nextSearch: string, { push = false } = {}) => {
      searched.current = nextSearch;
      void navigate(
        { search: queryOf(next) },
        { replace: !push, state: { search: nextSearch } satisfies SearchState },
      );
    },
    [navigate, queryOf],
  );

  // What was deleted is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (deleted !== undefined) show(view, search);
  }, [deleted, show, view, search]);

  // Going back to another search puts its text back in the field.
  useEffect(() => {
    if (search === searched.current) return;
    searched.current = search;
    setTyped(search);
  }, [search]);

  // Searches once the typing pauses.
  useEffect(() => {
    const wanted = typed.trim();
    if (wanted === searched.current) return;
    const timer = window.setTimeout(() => show({ ...view, page: 1 }, wanted), searchDelayMs);
    return () => window.clearTimeout(timer);
  }, [typed, view, show]);

  useEffect(() => {
    listNumber.current += 1;
    const number = listNumber.current;
    setStatus('loading');
    find(view, search)
      .then((answer) => {
        if (number !== listNumber.current) return;
        const last = Math.max(1, Math.ceil(answer.total / pageSize));
        if (view.page > last) {
          show({ ...view, page: last }, search); // the last page has gone, or never was
          return;
        }
        setFound(answer);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (number !== listNumber.current) return;
        if (error instanceof ApiError && error.status === 401) sessionEnded();
        else setStatus('failed');
      });
  }, [find, pageSize, view, search, attempt, show, sessionEnded]);

  return {
    view,
    search,
    /** The page that's shown, which stays there while the next one loads. */
    found,
    status,
    retry: () => setAttempt((count) => count + 1),
    typed,
    setTyped,
    show,
    /** Another filter starts at the first page, with what's typed by now. */
    filter: (change: Partial<View>) => show({ ...view, ...change, page: 1 }, typed.trim()),
    turnTo: (page: number) => {
      show({ ...view, page }, search, { push: true });
      list.current?.focus();
    },
    /** The section with the list, which takes the focus when a page is turned. */
    list,
    /** For what's opened from the list, so the way back finds the same one. */
    opened: { list: { query, search } },
  };
}

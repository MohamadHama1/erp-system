// What the page of a quote and the one of an invoice do alike (SPEC-sales §3, §5, §16, T42, T43):
// load it, say once what was just done, ask before what can't be undone, copy, delete, and download
// the PDF of one that's out (T44).
// - A page that's behind changes nothing, and shows how the document looks now instead.
// - The focus goes to what was said or asked, because the button that was pressed may be gone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { saveFile } from '../../lib/save-file.ts';
import {
  backToList,
  documentHref,
  type DocumentKind,
  type DocumentState,
  type ListState,
} from './paths.ts';

interface Message<What extends string> {
  tone: 'notice' | 'alert';
  what: What | 'failed';
}

/**
 * `What` is everything the page can say, `Busy` what it can be doing, and `Asked` what it asks about
 * first. `problems` turns the server's codes into what's said; any other is "something went wrong".
 */
export function useDocumentPage<
  Saved extends { id: string },
  What extends string,
  Busy extends string,
  Asked extends string,
>(of: DocumentKind, problems: Partial<Record<string, What>>) {
  type Doing = Busy | 'copy' | 'delete' | 'download';
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { list, done } = (location.state ?? {}) as DocumentState;
  const path = `/api/c/${encodeURIComponent(workspace)}/${of}/${encodeURIComponent(id)}`;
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
      { replace: true, state: (list === undefined ? {} : { list }) satisfies DocumentState },
    );
  }, [done, list, location.search, navigate]);

  // At once, or when the document it's about has loaded.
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

  /** What went wrong with an action. A page that was behind shows how the document looks now. */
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

  const opened: DocumentState = list === undefined ? {} : { list };

  return {
    ...loaded,
    workspace,
    id,
    path,
    /** For the pages opened from this one, so the way back to the list stays the same. */
    opened,
    back: backToList(of, workspace, list),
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
    /** Opens the copy, which says what `done` stands for. */
    copy: (done: DocumentState['done'] = 'copied') =>
      act('copy', async () => {
        const copied = await api.post<Saved>(`${path}/copy`);
        void navigate(documentHref(of, workspace, copied.id), {
          state: { ...opened, done } satisfies DocumentState,
        });
      }),
    /** Its PDF. The browser says itself that it's downloading, and where it went. */
    download: () =>
      act('download', async () => {
        const got = await api.getFile(`${path}/pdf`, `${of}.pdf`);
        if (got !== undefined) saveFile(got.file, got.name);
      }),
    remove: () =>
      act('delete', async () => {
        await api.delete(path);
        const { to, state } = backToList(of, workspace, list);
        void navigate(to, {
          replace: true,
          state: { ...state, deleted: true } satisfies ListState,
        });
      }),
  };
}

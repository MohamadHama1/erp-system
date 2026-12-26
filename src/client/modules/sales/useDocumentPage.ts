// What the page of a quote and the one of an invoice do alike (SPEC-sales §3, §5, §16, T42, T43), on top
// of what every such page does (usePageActions.ts): copy, delete, and download the PDF of one that's
// out (T44).
import { useLocation, useNavigate, useParams } from 'react-router';
import { usePageActions } from '../../components/usePageActions.ts';
import { api } from '../../lib/api.ts';
import { saveFile } from '../../lib/save-file.ts';
import {
  backToList,
  documentHref,
  type DocumentKind,
  type DocumentState,
  type ListState,
} from './paths.ts';

/** `What`, `Busy`, `Asked` and `problems` are those of `usePageActions`. */
export function useDocumentPage<
  Saved extends { id: string },
  What extends string,
  Busy extends string,
  Asked extends string,
>(of: DocumentKind, problems: Partial<Record<string, What>>) {
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const { list } = (useLocation().state ?? {}) as DocumentState;
  const path = `/api/c/${encodeURIComponent(workspace)}/${of}/${encodeURIComponent(id)}`;
  const page = usePageActions<Saved, What, Busy | 'copy' | 'delete' | 'download', Asked>(
    path,
    problems,
  );
  const { act } = page;
  const opened: DocumentState = list === undefined ? {} : { list };

  return {
    ...page,
    workspace,
    id,
    path,
    /** For the pages opened from this one, so the way back to the list stays the same. */
    opened,
    back: backToList(of, workspace, list),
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

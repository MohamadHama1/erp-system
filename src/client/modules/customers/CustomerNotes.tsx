// The notes on a customer's page (SPEC-customers §6, §10, T33), the newest on top.
import { useTranslation } from 'react-i18next';
import type { NotePage } from '../../../shared/customers/note.ts';
import { Remarks } from '../../components/Remarks.tsx';
import type { RemarkList } from '../../components/remark-list.ts';
import { api } from '../../lib/api.ts';

async function load(path: string, before?: string): Promise<RemarkList> {
  const query = before === undefined ? '' : `?before=${encodeURIComponent(before)}`;
  const { notes, next } = await api.get<NotePage>(`${path}${query}`);
  return { items: notes, next };
}

interface CustomerNotesProps {
  /** The customer's API address. */
  path: string;
  archived: boolean;
  /** Whether the reader may delete anyone's note. */
  canManage: boolean;
  onSessionEnded: () => void;
  /** The customer was deleted meanwhile. */
  onGone: () => void;
}

export function CustomerNotes({ path, ...rest }: CustomerNotesProps) {
  const { t } = useTranslation();
  return (
    <Remarks
      of="customers.notes"
      first="newest"
      path={`${path}/notes`}
      load={load}
      archivedCode="CUSTOMER_ARCHIVED"
      hint={t('customers.notes.hint')}
      {...rest}
    />
  );
}

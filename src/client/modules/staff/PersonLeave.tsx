// One person's leave under their work details (SPEC-staff §13, T35): their own, with the buttons to
// ask for more, or that of someone the reader approves for.
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LeaveButtons } from './LeaveButtons.tsx';
import { LeaveList } from './LeaveList.tsx';

/** `personId` is a membership's ID; left out, it's the reader's own leave. */
export function PersonLeave({ personId }: { personId?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const [page, setPage] = useState(1);
  const own = personId === undefined;
  const title = t(own ? 'staff.leave.list.yours' : 'staff.leave.title');
  return (
    <section className="leave-section" aria-labelledby={id}>
      <div className="leave-section-header">
        <h3 id={id} className="members-card-title">
          {title}
        </h3>
        {own && <LeaveButtons />}
      </div>
      <LeaveList
        label={title}
        query={own ? 'view=mine' : `view=team&person=${encodeURIComponent(personId)}`}
        page={page}
        onTurn={setPage}
        named={false}
        empty={t('staff.leave.list.none')}
      />
    </section>
  );
}

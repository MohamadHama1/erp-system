// One person: their work details, their vacation days (T36) and their leave (T35). It's someone's own
// page at /staff/<id>, and an Employee's staff page (SPEC-staff §13).
import type { ReactNode } from 'react';
import type { StaffMember } from '../../../shared/staff/balance.ts';
import { useSession } from '../identity/session.tsx';
import { Balance } from './Balance.tsx';
import { PersonLeave } from './PersonLeave.tsx';
import { ProfileView } from './ProfileView.tsx';
import { NotLoaded, type Loaded } from '../../components/useLoaded.tsx';

interface PersonProps {
  loaded: Loaded<StaffMember>;
  /** The way back to the list, for those who have one. */
  back?: ReactNode;
  /** Said once, after the form saved it. */
  saved?: boolean;
}

export function Person({ loaded, back, saved = false }: PersonProps) {
  const { session } = useSession();
  const { load, data, retry, set, sessionEnded } = loaded;
  if (load !== 'ready' || data === undefined) {
    return <NotLoaded load={load} retry={retry} back={back} />;
  }
  return (
    <ProfileView
      profile={data}
      back={back}
      saved={saved}
      // A saved phone number comes back without the balance, which it doesn't change.
      onChange={(changed) => set({ ...data, ...changed })}
      onSessionEnded={sessionEnded}
    >
      <Balance key={data.id} person={data} onSessionEnded={sessionEnded} />
      <PersonLeave {...(data.userId === session.user.id ? {} : { personId: data.id })} />
    </ProfileView>
  );
}

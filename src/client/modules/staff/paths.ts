// Where the staff pages live (SPEC-staff §13), and what they tell each other when moving.
import { workspaceHref } from '../identity/paths.ts';

export function staffHref(workspace: string): string {
  return workspaceHref(workspace, '/staff');
}

/** Someone's profile, by their membership's ID. */
export function profileHref(workspace: string, id: string): string {
  return `${staffHref(workspace)}/${encodeURIComponent(id)}`;
}

export function editProfileHref(workspace: string, id: string): string {
  return `${profileHref(workspace, id)}/edit`;
}

/** What the form just did, for the profile to say once. It goes in the history's own state. */
export interface ProfileState {
  done?: 'saved';
}

/** The Leave tab (T35), for Owners and Managers. An Employee's leave is on their own staff page. */
export function leaveHref(workspace: string): string {
  return `${staffHref(workspace)}/leave`;
}

export function newLeaveHref(workspace: string): string {
  return `${leaveHref(workspace)}/new`;
}

export function leaveDetailHref(workspace: string, id: string): string {
  return `${leaveHref(workspace)}/${encodeURIComponent(id)}`;
}

/** For the form: which kind to start with. In the history's own state, as an address is logged. */
export interface NewLeaveState {
  sick?: boolean;
}

/** For one leave: where its way back leads, and what the form just did, to say once. */
export interface LeaveState {
  from?: string;
  done?: 'sent' | 'recorded' | 'approvedAtOnce';
}

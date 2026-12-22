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

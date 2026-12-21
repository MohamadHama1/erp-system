// Where deleting a member lives (SPEC-privacy §6, T28), and what the members page is told after it.
import { membersHref } from '../identity/paths.ts';

/** The page that deletes a member, by their membership's ID. */
export function erasureHref(workspace: string, memberId: string): string {
  return `${membersHref(workspace)}/${encodeURIComponent(memberId)}/delete`;
}

/** What the members page is told after a deletion, to say "<name> was deleted" once. */
export interface MembersState {
  deleted?: string;
}

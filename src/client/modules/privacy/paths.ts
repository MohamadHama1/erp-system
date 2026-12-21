// Where deleting a member lives (SPEC-privacy §6, T28), and what the members page is told after it.
// The staff privacy notice's address and its links (§8.2, T29).
import { membersHref, workspaceHome } from '../identity/paths.ts';

/** The page that deletes a member, by their membership's ID. */
export function erasureHref(workspace: string, memberId: string): string {
  return `${membersHref(workspace)}/${encodeURIComponent(memberId)}/delete`;
}

/** What the members page is told after a deletion, to say "<name> was deleted" once. */
export interface MembersState {
  deleted?: string;
}

/** The staff privacy notice, from the account menu (T29). */
export function privacyNoticeHref(workspace: string): string {
  return `${workspaceHome(workspace)}/privacy`;
}

/** A mailto: link to an address the server checked, with its local part encoded. */
export function mailtoOf(address: string): string {
  const at = address.lastIndexOf('@');
  return `mailto:${encodeURIComponent(address.slice(0, at))}${address.slice(at)}`;
}

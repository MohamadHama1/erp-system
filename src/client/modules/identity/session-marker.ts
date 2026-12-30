// Which workspace this browser last signed in to, so a session that ends on the server (idle, open
// too long, account switched off) shows "Your session ended" instead of a bare login page
// (SPEC-identity §7). Only the workspace address is kept: it's public, like a URL.

import { isDemoWorkspace } from '../../../shared/identity/workspace-address.ts';

const key = 'erp.signedIn';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function markSignedIn(storage: Store | undefined, workspace: string): void {
  try {
    storage?.setItem(key, workspace);
  } catch {
    // Storage full or blocked: the login page just won't say the session ended.
  }
}

export function forgetSignedIn(storage: Store | undefined): void {
  try {
    storage?.removeItem(key);
  } catch {
    // as above
  }
}

/** Whether this browser may still be signed in to a company of someone's own, rather than a demo. */
export function signedInToCompany(storage: Store | undefined): boolean {
  try {
    const workspace = storage?.getItem(key) ?? undefined;
    return workspace !== undefined && !isDemoWorkspace(workspace);
  } catch {
    return false;
  }
}

/** True if this browser was signed in to the workspace. Says so once, then forgets it. */
export function takeSessionEnded(storage: Store | undefined, workspace: string): boolean {
  try {
    if (storage?.getItem(key) !== workspace) return false;
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

// Addresses inside a workspace (SPEC-identity §7–8): the app lives under /c/<workspace>/, and each
// workspace has its own login page at /c/<workspace>/login and its 2FA pages outside the app.

import { isDemoWorkspace } from '../../../shared/identity/workspace-address.ts';

/** Trying the demo (SPEC-website §9): what it is, and Sweden or Germany. */
export const demoHref = '/demo';

/** The workspace's dashboard: `/c/nordvik-lund`. */
export function workspaceHome(workspace: string): string {
  return `/c/${workspace}`;
}

/** A page of the app, from its path in nav.ts: `/customers` → `/c/nordvik-lund/customers`. */
export function workspaceHref(workspace: string, path: string): string {
  return path === '/' ? workspaceHome(workspace) : `${workspaceHome(workspace)}${path}`;
}

/** Where to sign in. Nobody can sign in to a demo company again, so there it's the demo's own page. */
export function loginHref(workspace: string): string {
  if (isDemoWorkspace(workspace)) return demoHref;
  return `${workspaceHome(workspace)}/login`;
}

/** Setting up 2FA, which comes before anything else in the app (T20). */
export function twoFactorSetupHref(workspace: string): string {
  return `${workspaceHome(workspace)}/two-factor/setup`;
}

/** "Two-step sign-in" in the account menu: new backup codes (T20). */
export function twoFactorSettingsHref(workspace: string): string {
  return `${workspaceHome(workspace)}/account/two-factor`;
}

/** The Owner's members page (T21): invitations, roles, and switching accounts off and on. */
export function membersHref(workspace: string): string {
  return `${workspaceHome(workspace)}/settings/members`;
}

/** The Owner's security log page (T24). */
export function securityLogHref(workspace: string): string {
  return `${workspaceHome(workspace)}/settings/security-log`;
}

/** The Owner's company details page (T27): what quotes and invoices say about the company. */
export function companySettingsHref(workspace: string): string {
  return `${workspaceHome(workspace)}/settings/company`;
}

/** The page inside the workspace: `/c/nordvik-lund/customers/42` → `/customers/42`. */
export function pathInWorkspace(pathname: string): string {
  const match = /^\/c\/[^/]+(\/.*)?$/.exec(pathname);
  if (match === null) return pathname;
  return match[1] ?? '/';
}

/** Whether an address is the workspace's login page, with either of its steps. */
export function isLoginPage(workspace: string, pathname: string): boolean {
  const login = loginHref(workspace);
  return pathname === login || pathname.startsWith(`${login}/`);
}

/**
 * Where to go after signing in: back to the page the session ended on, but only a page of this
 * workspace's app, and never the login page or 2FA setup.
 */
export function returnPath(workspace: string, from: unknown): string {
  const home = workspaceHome(workspace);
  if (typeof from !== 'string') return home;
  const inApp = from === home || from.startsWith(`${home}/`);
  const under = (path: string) => from === path || from.startsWith(`${path}/`);
  return inApp && !isLoginPage(workspace, from) && !under(twoFactorSetupHref(workspace))
    ? from
    : home;
}

/**
 * The workspace address someone typed or pasted on step 1: the address itself, or a whole link
 * such as `erp.example.com/c/nordvik-lund/login`, from which the address is taken.
 */
export function workspaceFromInput(input: string): string {
  const typed = input.trim().toLowerCase();
  const fromLink = /(?:^|\/)c\/([^/?#\s]+)/.exec(typed);
  return fromLink?.[1] ?? typed;
}

// The Owner's members page (SPEC-identity §9, "T21: design and threat model"), in the app shell at
// /c/<workspace>/settings/members: invite someone with a role, change a role, switch an account off
// or on, reset someone's lost 2FA (T23), and send an invitation again or revoke it. The server
// decides who may do it (only the Owner) and when a code is needed first (ADM-2): when it answers
// REAUTH_REQUIRED, the page asks for a code, then repeats what was asked.
//
// Role changes and switching off sit in menus, so each one is a deliberate choice: a native select
// would send a change for every arrow key pressed on it. The same menu exports a member's data and
// opens their deletion page (SPEC-privacy §5–§6, T28); after a deletion, the page says so once. Resetting 2FA asks first, and tells the
// Owner to check who is asking, since someone with a stolen password would ask for exactly this.
import {
  ChevronDown,
  Download,
  Ellipsis,
  Send,
  ShieldOff,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';
import {
  inviteBody,
  type MemberInfo,
  type MembersInfo,
  type MemberStatus,
  type PendingInvitation,
} from '../../../shared/identity/members.ts';
import type { SessionRole, TwoFactorCodeBody } from '../../../shared/identity/session.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { ApiError, api, asksForCode } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CodeForm, type CodeProblem } from './CodeForm.tsx';
import { minutesAndSeconds, useCountdown } from './countdown.ts';
import { downloadExport } from '../privacy/download.ts';
import { erasureHref, type DeletedState } from '../privacy/paths.ts';
import { useSession, useSessionEnded } from './session.tsx';

const roles: readonly SessionRole[] = ['owner', 'manager', 'employee'];

/** Something the Owner asked for, kept while a code is asked for first. */
type Action =
  | { kind: 'invite'; email: string; role: SessionRole }
  | { kind: 'role'; member: MemberInfo; role: SessionRole }
  | { kind: 'status'; member: MemberInfo; status: MemberStatus }
  | { kind: 'twoFactor'; member: MemberInfo }
  | { kind: 'export'; member: MemberInfo }
  | { kind: 'resend'; invitation: PendingInvitation }
  | { kind: 'revoke'; invitation: PendingInvitation };

type Load = 'loading' | 'ready' | 'forbidden' | 'failed';
type EmailError = 'required' | 'invalid' | 'alreadyMember';
/** What the page says after an action. Kept as what happened, so it follows a language change. */
type Message =
  | { tone: 'notice'; done: Action }
  | { tone: 'notice'; deleted: string }
  | { tone: 'alert'; problem: 'failed' | 'changedMeanwhile' | 'throttled' }
  | { tone: 'alert'; problem: 'limit' | 'exportLimit'; retryAfterSeconds: number };

/** What's being sent, so only that row or form shows it's busy. */
function actionKey(action: Action): string {
  switch (action.kind) {
    case 'invite':
      return 'invite';
    case 'role':
    case 'status':
    case 'twoFactor':
    case 'export':
      return `member:${action.member.id}`;
    case 'resend':
    case 'revoke':
      return `invitation:${action.invitation.id}`;
  }
}

export default function MembersPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const inDemo = session.demoEndsAt !== undefined;
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const company = session.workspace.name;
  const { secondsLeft, start: wait } = useCountdown();
  const { deleted } = (location.state ?? {}) as DeletedState;

  const [load, setLoad] = useState<Load>('loading');
  const [data, setData] = useState<MembersInfo>({ members: [], invitations: [] });
  const [message, setMessage] = useState<Message | undefined>(
    deleted === undefined ? undefined : { tone: 'notice', deleted },
  );
  const [busy, setBusy] = useState<string | undefined>();
  const [pending, setPending] = useState<Action | undefined>();
  // The member whose 2FA the Owner is about to reset, while the page asks whether they're sure.
  const [confirming, setConfirming] = useState<MemberInfo | undefined>();
  const confirmTitle = useRef<HTMLHeadingElement>(null);
  // Set when "Reset two-step sign-in" is chosen, so the menu doesn't take focus back as it closes.
  const openingConfirm = useRef(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<SessionRole>('employee');
  const [emailError, setEmailError] = useState<EmailError | undefined>();
  const emailInput = useRef<HTMLInputElement>(null);
  const messageBox = useRef<HTMLParagraphElement>(null);
  // Counts up when the control that was used has gone (a revoked row, the code prompt): the message
  // takes focus instead, so keyboard and screen reader users aren't dropped at the top of the page.
  const [focusMessage, setFocusMessage] = useState(0);

  const title = t('identity.members.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const sessionEnded = useSessionEnded();

  const refresh = useCallback(async () => {
    try {
      setData(await api.get<MembersInfo>(`${apiBase}/members`));
      setLoad('ready');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) sessionEnded();
      else if (error instanceof ApiError && error.status === 403) setLoad('forbidden');
      // A list already shown stays; only a first load that failed says so.
      else setLoad((current) => (current === 'ready' ? current : 'failed'));
    }
  }, [apiBase, sessionEnded]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // "<name> was deleted" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (deleted !== undefined) {
      void navigate(location.pathname, { replace: true, state: null });
    }
  }, [deleted, location.pathname, navigate]);

  useEffect(() => {
    if (focusMessage > 0) messageBox.current?.focus();
  }, [focusMessage]);

  const roleName = (value: SessionRole) => t(`identity.account.roles.${value}`);
  const dateFormat = new Intl.DateTimeFormat(language, { dateStyle: 'medium' });

  function doneMessage(action: Action): string {
    switch (action.kind) {
      case 'invite':
        return t('identity.members.sent', { email: action.email });
      case 'role':
        return t('identity.members.roleChanged', {
          name: action.member.name,
          role: roleName(action.role),
        });
      case 'status':
        return action.status === 'disabled'
          ? t('identity.members.switchedOff', { name: action.member.name })
          : t('identity.members.switchedOn', { name: action.member.name });
      case 'twoFactor':
        return t('identity.members.resetDone', { name: action.member.name });
      case 'export':
        return t('privacy.member.exported', { name: action.member.name });
      case 'resend':
        return t('identity.members.resent', { email: action.invitation.email });
      case 'revoke':
        return t('identity.members.revoked', { email: action.invitation.email });
    }
  }

  function send(action: Action): Promise<unknown> {
    switch (action.kind) {
      case 'invite':
        return api.post(`${apiBase}/invitations`, {
          email: action.email,
          role: action.role,
          language,
        });
      case 'role':
        return api.post(`${apiBase}/members/${action.member.id}/role`, { role: action.role });
      case 'status':
        return api.post(`${apiBase}/members/${action.member.id}/status`, {
          status: action.status,
        });
      case 'twoFactor':
        return api.post(`${apiBase}/members/${action.member.id}/two-factor-reset`, { language });
      case 'export':
        return downloadExport(apiBase, { scope: 'member', memberId: action.member.id, language });
      case 'resend':
        return api.post(`${apiBase}/invitations/${action.invitation.id}/resend`);
      case 'revoke':
        return api.delete(`${apiBase}/invitations/${action.invitation.id}`);
    }
  }

  async function perform(action: Action): Promise<void> {
    // One change at a time. The menus' buttons stay enabled while one runs, so the menu can hand
    // focus back to the button it opened from.
    if (busy !== undefined) return;
    const afterCode = pending !== undefined;
    setMessage(undefined);
    setBusy(actionKey(action));
    try {
      await send(action);
      setPending(undefined);
      setMessage({ tone: 'notice', done: action });
      if (action.kind === 'invite') {
        setEmail('');
        setRole('employee');
      }
      if (action.kind !== 'export') await refresh();
      // The control that was used has gone: the code prompt, the revoked row, the question.
      if (afterCode || action.kind === 'revoke' || action.kind === 'twoFactor') {
        setFocusMessage((count) => count + 1);
      }
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setMessage({ tone: 'alert', problem: 'failed' });
      } else if (asksForCode(error)) {
        setPending(action);
      } else if (error.status === 401) {
        sessionEnded();
      } else if (error.code === 'ALREADY_MEMBER') {
        setPending(undefined);
        setEmailError('alreadyMember');
        emailInput.current?.focus();
      } else if (error.code === 'TWO_FACTOR_OFF') {
        // Another Owner reset it meanwhile.
        setPending(undefined);
        setMessage({ tone: 'alert', problem: 'changedMeanwhile' });
        setFocusMessage((count) => count + 1);
        await refresh();
      } else if (error.status === 429) {
        setPending(undefined);
        setMessage({
          tone: 'alert',
          problem: action.kind === 'export' ? 'exportLimit' : 'limit',
          retryAfterSeconds: error.retryAfterSeconds ?? 60,
        });
      } else if (error.status === 404) {
        // Someone else changed it meanwhile: show the list as it is now.
        setPending(undefined);
        setMessage({ tone: 'alert', problem: 'changedMeanwhile' });
        await refresh();
      } else if (error.status === 403) {
        setLoad('forbidden');
      } else {
        setMessage({ tone: 'alert', problem: 'failed' });
      }
    } finally {
      setBusy(undefined);
    }
  }

  async function reauthenticate(body: TwoFactorCodeBody): Promise<CodeProblem | undefined> {
    setMessage(undefined);
    try {
      await api.post(`${apiBase}/reauth`, body);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 422) return error.code === 'INVALID_CODE' ? 'wrong' : 'format';
        if (error.status === 429) {
          wait(error.retryAfterSeconds ?? 60);
          setMessage({ tone: 'alert', problem: 'throttled' });
          return undefined;
        }
        if (error.status === 401) {
          sessionEnded();
          return undefined;
        }
      }
      setMessage({ tone: 'alert', problem: 'failed' });
      return undefined;
    }
    if (pending !== undefined) await perform(pending);
    return undefined;
  }

  function askToReset(member: MemberInfo): void {
    setMessage(undefined);
    setPending(undefined);
    openingConfirm.current = true;
    setConfirming(member);
  }

  /** Back to the member's actions button, where the Owner was. */
  function cancelReset(): void {
    const member = confirming;
    setConfirming(undefined);
    if (member !== undefined) {
      document.querySelector<HTMLButtonElement>(`[data-actions-for="${member.id}"]`)?.focus();
    }
  }

  function confirmReset(): void {
    if (confirming === undefined) return;
    setConfirming(undefined);
    void perform({ kind: 'twoFactor', member: confirming });
  }

  function invite(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsed = inviteBody.safeParse({ email, role, language });
    if (!parsed.success) {
      setEmailError(email.trim() === '' ? 'required' : 'invalid');
      emailInput.current?.focus();
      return;
    }
    void perform({ kind: 'invite', email: parsed.data.email, role: parsed.data.role });
  }

  if (load === 'loading') {
    return (
      <p className="page-loading" role="status">
        {t('identity.members.loading')}
      </p>
    );
  }

  if (load === 'forbidden' || load === 'failed') {
    const forbidden = load === 'forbidden';
    return (
      <section className="card members-blocked" aria-labelledby={`${id}-blocked`}>
        <h2 id={`${id}-blocked`} className="members-title">
          {forbidden ? t('identity.members.ownerOnlyTitle') : title}
        </h2>
        <p className="members-intro">
          {forbidden
            ? t('identity.members.ownerOnlyBody', { company })
            : t('identity.members.failed')}
        </p>
        {!forbidden && (
          <div className="button-row">
            <button type="button" className="button-secondary" onClick={() => void refresh()}>
              {t('identity.twoFactor.retry')}
            </button>
          </div>
        )}
      </section>
    );
  }

  let messageText = '';
  if (message?.tone === 'notice') {
    messageText =
      'deleted' in message
        ? t('privacy.member.deleted', { name: message.deleted })
        : doneMessage(message.done);
  } else if (message?.problem === 'limit' || message?.problem === 'exportLimit') {
    const key =
      message.problem === 'limit' ? 'identity.members.limit' : 'privacy.company.exportLimit';
    messageText = t(key, { time: minutesAndSeconds(message.retryAfterSeconds) });
  } else if (message?.problem === 'throttled') {
    messageText = t('identity.twoFactor.reauth.throttled');
  } else if (message !== undefined) messageText = t(`identity.members.${message.problem}`);

  let emailErrorText: string | undefined;
  if (emailError === 'alreadyMember') {
    emailErrorText = t('identity.members.alreadyMember', { company });
  } else if (emailError === 'required') {
    emailErrorText = t('identity.signup.required');
  } else if (emailError === 'invalid') {
    emailErrorText = t('identity.signup.invalidEmail');
  }

  return (
    <div className="members-page">
      <div className="members-header">
        <h2 className="members-title">{title}</h2>
        <p className="members-intro">{t('identity.members.intro', { company })}</p>
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={message.tone === 'alert' ? 'form-alert' : 'form-notice'}
          role={message.tone === 'alert' ? 'alert' : 'status'}
        >
          {messageText}
        </p>
      )}

      {confirming !== undefined && (
        <section className="card members-card members-confirm" aria-labelledby={`${id}-confirm`}>
          <h3 ref={confirmTitle} id={`${id}-confirm`} tabIndex={-1} className="members-card-title">
            {t('identity.members.resetTitle', { name: confirming.name })}
          </h3>
          <p className="members-card-intro">
            {t('identity.members.resetCheck', { name: confirming.name })}
          </p>
          <p className="members-card-intro">{t('identity.members.resetEffect')}</p>
          <div className="button-row">
            <button type="button" className="button-primary" onClick={confirmReset}>
              {t('identity.members.resetConfirm')}
            </button>
            <button type="button" className="button-secondary" onClick={cancelReset}>
              {t('identity.members.cancel')}
            </button>
          </div>
        </section>
      )}

      {pending !== undefined && (
        <section className="card members-card" aria-labelledby={`${id}-reauth`}>
          <h3 id={`${id}-reauth`} className="members-card-title">
            {t('identity.twoFactor.reauth.title')}
          </h3>
          <p className="members-card-intro">{t('identity.members.reauthIntro')}</p>
          <div className="members-reauth">
            <CodeForm
              allowBackupCode
              submitLabel={t('identity.twoFactor.reauth.submit')}
              busyLabel={t('identity.twoFactor.checking')}
              waitLabel={
                secondsLeft > 0
                  ? t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) })
                  : undefined
              }
              send={reauthenticate}
            />
            <button type="button" className="text-link" onClick={() => setPending(undefined)}>
              {t('identity.twoFactor.reauth.cancel')}
            </button>
          </div>
        </section>
      )}

      <section className="card members-card" aria-labelledby={`${id}-invite`}>
        <h3 id={`${id}-invite`} className="members-card-title">
          {t('identity.members.inviteTitle')}
        </h3>
        {inDemo ? (
          <p className="members-card-intro">{t('identity.demo.noInvitations')}</p>
        ) : (
          <form className="invite-form" noValidate onSubmit={invite}>
            <div className="field invite-email">
              <label className="field-label" htmlFor={`${id}-email`}>
                {t('identity.members.email')}
              </label>
              <input
                ref={emailInput}
                id={`${id}-email`}
                className="input"
                type="email"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                maxLength={254}
                value={email}
                aria-invalid={emailError !== undefined}
                aria-describedby={emailError === undefined ? undefined : `${id}-email-error`}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(undefined);
                }}
              />
              {emailErrorText !== undefined && (
                <p id={`${id}-email-error`} className="field-error">
                  {emailErrorText}
                </p>
              )}
            </div>
            <div className="field invite-role">
              <label className="field-label" htmlFor={`${id}-role`}>
                {t('identity.members.role')}
              </label>
              <select
                id={`${id}-role`}
                className="input"
                value={role}
                aria-describedby={`${id}-role-hint`}
                onChange={(event) => {
                  const chosen = roles.find((option) => option === event.target.value);
                  if (chosen !== undefined) setRole(chosen);
                }}
              >
                {roles.map((value) => (
                  <option key={value} value={value}>
                    {roleName(value)}
                  </option>
                ))}
              </select>
            </div>
            <p id={`${id}-role-hint`} className="field-hint invite-hint">
              {t(`identity.members.roleHint.${role}`)}
            </p>
            <button
              type="submit"
              className="button-primary invite-submit"
              disabled={busy === 'invite'}
              aria-busy={busy === 'invite'}
            >
              {busy === 'invite' ? t('identity.members.sending') : t('identity.members.send')}
            </button>
          </form>
        )}
      </section>

      <section className="card members-card" aria-labelledby={`${id}-people`}>
        <h3 id={`${id}-people`} className="members-card-title">
          {t('identity.members.peopleTitle')}{' '}
          <span className="members-count">{data.members.length}</span>
        </h3>
        <ul className="member-list">
          {data.members.map((member) => {
            const self = member.userId === session.user.id;
            const working = busy === `member:${member.id}`;
            return (
              <li key={member.id} className="member-row" aria-busy={working}>
                <div className="member-who">
                  <p className="member-name">
                    <span className="member-name-text">{member.name}</span>
                    {self && <span className="member-tag">{t('identity.members.you')}</span>}
                    {member.status === 'disabled' && (
                      <span className="member-tag" data-tone="warning">
                        {t('identity.members.switchedOffTag')}
                      </span>
                    )}
                  </p>
                  <p className="member-detail">
                    <bdi dir="ltr">{member.email}</bdi>
                    {!member.twoFactorEnabled && <span>{t('identity.members.noTwoFactor')}</span>}
                  </p>
                </div>
                {self ? (
                  <p className="member-role-text">{roleName(member.role)}</p>
                ) : (
                  <div className="member-actions">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="button-secondary member-role"
                          aria-label={t('identity.members.roleFor', {
                            name: member.name,
                            role: roleName(member.role),
                          })}
                        >
                          {roleName(member.role)}
                          <ChevronDown className="button-icon" aria-hidden="true" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuLabel>{t('identity.members.role')}</DropdownMenuLabel>
                        <DropdownMenuRadioGroup
                          value={member.role}
                          onValueChange={(value) => {
                            const chosen = roles.find((option) => option === value);
                            if (chosen !== undefined && chosen !== member.role) {
                              void perform({ kind: 'role', member, role: chosen });
                            }
                          }}
                        >
                          {roles.map((value) => (
                            <DropdownMenuRadioItem key={value} value={value}>
                              {roleName(value)}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <IconButton
                          label={t('identity.members.actionsFor', { name: member.name })}
                          data-actions-for={member.id}
                        >
                          <Ellipsis className="size-5" aria-hidden="true" />
                        </IconButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        onCloseAutoFocus={(event) => {
                          if (!openingConfirm.current) return;
                          openingConfirm.current = false;
                          event.preventDefault();
                          confirmTitle.current?.focus();
                        }}
                      >
                        {member.status === 'active' ? (
                          <DropdownMenuItem
                            onSelect={() =>
                              void perform({ kind: 'status', member, status: 'disabled' })
                            }
                          >
                            <UserX className="menu-item-icon" aria-hidden="true" />
                            {t('identity.members.switchOff')}
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            onSelect={() =>
                              void perform({ kind: 'status', member, status: 'active' })
                            }
                          >
                            <UserCheck className="menu-item-icon" aria-hidden="true" />
                            {t('identity.members.switchOn')}
                          </DropdownMenuItem>
                        )}
                        {member.twoFactorEnabled && (
                          <DropdownMenuItem onSelect={() => askToReset(member)}>
                            <ShieldOff className="menu-item-icon" aria-hidden="true" />
                            {t('identity.members.resetTwoFactor')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => void perform({ kind: 'export', member })}>
                          <Download className="menu-item-icon" aria-hidden="true" />
                          {t('privacy.member.export')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="menu-item-danger"
                          onSelect={() => void navigate(erasureHref(workspace, member.id))}
                        >
                          <Trash2 className="menu-item-icon" aria-hidden="true" />
                          {t('privacy.member.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card members-card" aria-labelledby={`${id}-waiting`}>
        <h3 id={`${id}-waiting`} className="members-card-title">
          {t('identity.members.invitationsTitle')}{' '}
          <span className="members-count">{data.invitations.length}</span>
        </h3>
        {data.invitations.length === 0 ? (
          <p className="members-empty">{t('identity.members.noInvitations')}</p>
        ) : (
          <ul className="member-list">
            {data.invitations.map((invitation) => {
              const working = busy === `invitation:${invitation.id}`;
              return (
                <li key={invitation.id} className="member-row" aria-busy={working}>
                  <div className="member-who">
                    <p className="member-name">
                      <bdi dir="ltr" className="member-name-text">
                        {invitation.email}
                      </bdi>
                      {invitation.expired && (
                        <span className="member-tag" data-tone="warning">
                          {t('identity.members.expired')}
                        </span>
                      )}
                    </p>
                    <p className="member-detail">
                      <span>{roleName(invitation.role)}</span>
                      <span>
                        {invitation.invitedBy === null
                          ? t('identity.members.invitedByFormer', { company })
                          : t('identity.members.invitedBy', { name: invitation.invitedBy })}
                      </span>
                      {!invitation.expired && (
                        <span>
                          {t('identity.members.expires', {
                            date: dateFormat.format(new Date(invitation.expiresAt)),
                          })}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="member-actions">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <IconButton
                          label={t('identity.members.invitationActionsFor', {
                            email: invitation.email,
                          })}
                        >
                          <Ellipsis className="size-5" aria-hidden="true" />
                        </IconButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem
                          onSelect={() => void perform({ kind: 'resend', invitation })}
                        >
                          <Send
                            className="menu-item-icon menu-item-icon-directional"
                            aria-hidden="true"
                          />
                          {t('identity.members.resend')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => void perform({ kind: 'revoke', invitation })}
                        >
                          <X className="menu-item-icon" aria-hidden="true" />
                          {t('identity.members.revoke')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// One quote (SPEC-sales §3, §16, T42), at /c/<workspace>/quotes/<id>: the document as it's printed,
// where it stands, and the next step as the main button.
// - A draft lists what's missing, with the way to the page that fixes it. Marking it as sent asks
//   first, because nothing in it can change after that. The server gets the version and the total
//   that are shown here, and sends nothing if either is no longer right.
// - The customer's answer can be undone. A quote that has expired says so before it's accepted.
// - A page that's behind changes nothing, and shows how the quote looks now instead.
import {
  ArrowLeft,
  CircleCheck,
  CircleX,
  Copy,
  Ellipsis,
  Pencil,
  Send,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import type { Quote, QuoteAnswer, QuoteSend } from '../../../shared/sales/quote.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { fieldLabel } from '../company/labels.ts';
import { customerHref } from '../customers/paths.ts';
import { companySettingsHref } from '../identity/paths.ts';
import { useSession } from '../identity/session.tsx';
import {
  backToQuotes,
  editQuoteHref,
  quoteHref,
  type QuotesState,
  type QuoteState,
} from './paths.ts';
import { QuoteDocument } from './QuoteDocument.tsx';
import { QuoteStatusTag } from './QuoteStatusTag.tsx';

type Done = 'added' | 'saved' | 'copied' | 'sent' | 'accepted' | 'rejected' | 'undone';
type Problem = 'failed' | 'meanwhile' | 'notReady' | 'customerDeleted';
type Message = { tone: 'notice'; done: Done } | { tone: 'alert'; problem: Problem };

/** What's asked before it's done. */
type Asked = 'send' | 'acceptExpired' | 'delete';
type Busy = 'send' | 'answer' | 'copy' | 'delete';

export default function QuotePage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { list, done } = (location.state ?? {}) as QuoteState;
  const path = `/api/c/${encodeURIComponent(workspace)}/quotes/${encodeURIComponent(id)}`;
  const { load, data: quote, set, gone, retry, sessionEnded } = useLoaded<Quote>(path);

  const [message, setMessage] = useState<Message | undefined>();
  const [busy, setBusy] = useState<Busy | undefined>();
  const [asking, setAsking] = useState<Asked | undefined>();
  const messageBox = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const missingTitle = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);

  const pageName = quote?.number ?? t('platform.modules.quotes.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  // What the page before did is said once: going back or reloading doesn't say it again. A copy
  // opens on this same page, so it's read from every move.
  useEffect(() => {
    if (done === undefined) return;
    setMessage({ tone: 'notice', done });
    void navigate(
      { search: location.search },
      { replace: true, state: (list === undefined ? {} : { list }) satisfies QuoteState },
    );
  }, [done, list, location.search, navigate]);

  // The button that was pressed may have made way for another, so the message takes the focus: at
  // once, or when the quote it's about has loaded.
  const isShown = quote !== undefined && load === 'ready';
  useEffect(() => {
    if (isShown && message !== undefined) messageBox.current?.focus();
  }, [isShown, message]);

  // The question has the focus, whether it was asked from the menu or a button.
  useEffect(() => {
    if (asking !== undefined) question.current?.focus();
  }, [asking]);

  const back = (
    <Link {...backToQuotes(workspace, list)} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t('quotes.back')}
    </Link>
  );
  if (quote === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={retry} back={back} of="quotes" />;
  }
  const { status, number, customer, missing } = quote;
  const { country, name: company } = session.workspace;
  const isMissing = missing.quote.length + missing.company.length > 0;
  const opened: QuoteState = list === undefined ? {} : { list };

  /** What went wrong with an action. A page that was behind shows how the quote looks now. */
  async function refused(error: unknown): Promise<void> {
    if (error instanceof ApiError && error.status === 401) return sessionEnded();
    if (error instanceof ApiError && error.status === 404) return gone();
    const code = error instanceof ApiError ? error.code : undefined;
    const behind: Partial<Record<string, Problem>> = {
      CHANGED_MEANWHILE: 'meanwhile',
      ALREADY_ISSUED: 'meanwhile',
      NOT_READY: 'notReady',
      CUSTOMER_DELETED: 'customerDeleted',
    };
    const problem = code === undefined ? undefined : behind[code];
    if (problem !== undefined) {
      try {
        set(await api.get<Quote>(path));
        return setMessage({ tone: 'alert', problem });
      } catch {
        // It can't be shown either, so the action has simply failed.
      }
    }
    setMessage({ tone: 'alert', problem: 'failed' });
  }

  async function act(what: Busy, work: () => Promise<void>): Promise<void> {
    if (busy !== undefined) return;
    setMessage(undefined);
    setBusy(what);
    try {
      await work();
      setAsking(undefined);
    } catch (error) {
      setAsking(undefined);
      await refused(error);
    } finally {
      setBusy(undefined);
    }
  }

  const send = (total: number, updatedAt: string) =>
    act('send', async () => {
      set(await api.post<Quote>(`${path}/send`, { updatedAt, total } satisfies QuoteSend));
      setMessage({ tone: 'notice', done: 'sent' });
    });

  const answer = (body: QuoteAnswer) =>
    act('answer', async () => {
      set(await api.post<Quote>(`${path}/answer`, body));
      setMessage({ tone: 'notice', done: body.to === 'sent' ? 'undone' : body.to });
    });

  const copy = () =>
    act('copy', async () => {
      const copied = await api.post<Quote>(`${path}/copy`);
      void navigate(quoteHref(workspace, copied.id), {
        state: { ...opened, done: 'copied' } satisfies QuoteState,
      });
    });

  const remove = () =>
    act('delete', async () => {
      await api.delete(path);
      const { to, state } = backToQuotes(workspace, list);
      void navigate(to, {
        replace: true,
        state: { ...state, deleted: true } satisfies QuotesState,
      });
    });

  function ask(what: Asked): void {
    setMessage(undefined);
    setAsking(what);
  }

  function textOf(shown: Message): string {
    if (shown.tone === 'alert') {
      return {
        failed: t('quotes.detail.actionFailed'),
        meanwhile: t('quotes.detail.meanwhile'),
        notReady: t('quotes.detail.notReady'),
        customerDeleted: t('quotes.detail.customerDeleted'),
      }[shown.problem];
    }
    return {
      added: t('quotes.detail.wasAdded'),
      saved: t('quotes.detail.wasSaved'),
      copied: t('quotes.detail.wasCopied'),
      sent: t('quotes.detail.wasSent', { number: number ?? '' }),
      accepted: t('quotes.detail.wasAccepted'),
      rejected: t('quotes.detail.wasRejected'),
      undone: t('quotes.detail.wasUndone'),
    }[shown.done];
  }

  const dayOf = (moment: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(moment));

  const copyButton = (main: boolean) => (
    <ActionButton icon={Copy} main={main} busy={busy === 'copy'} onClick={() => void copy()}>
      {t('quotes.detail.copy')}
    </ActionButton>
  );
  // Without the customer there's nobody to wait for, so an answer can't be undone any more.
  const undoButton = customer !== null && (status === 'accepted' || status === 'rejected') && (
    <ActionButton
      icon={Undo2}
      busy={busy === 'answer'}
      onClick={() => void answer({ from: status, to: 'sent' })}
    >
      {t('quotes.detail.undo')}
    </ActionButton>
  );

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            {number === null ? t('quotes.detail.draft') : <bdi dir="ltr">{number}</bdi>}
          </h2>
          <p className="customer-kind project-status">
            <QuoteStatusTag status={status} />
            <QuoteFor quote={quote} workspace={workspace} />
          </p>
        </div>
        <div className="customer-actions">
          {status === 'draft' && (
            <>
              <ActionButton
                buttonRef={mainButton}
                icon={Send}
                main
                busy={busy === 'send'}
                // With something missing, it leads to what that is.
                onClick={() => (isMissing ? missingTitle.current?.focus() : ask('send'))}
              >
                {t('quotes.detail.send')}
              </ActionButton>
              <Link to={editQuoteHref(workspace, id)} state={opened} className="button-secondary">
                <Pencil className="button-icon" aria-hidden="true" />
                {t('quotes.detail.edit')}
              </Link>
            </>
          )}
          {(status === 'sent' || status === 'expired') && (
            <>
              <ActionButton
                buttonRef={mainButton}
                icon={CircleCheck}
                main
                busy={busy === 'answer'}
                onClick={() =>
                  status === 'expired'
                    ? ask('acceptExpired')
                    : void answer({ from: 'sent', to: 'accepted' })
                }
              >
                {t('quotes.detail.accept')}
              </ActionButton>
              <ActionButton
                icon={CircleX}
                busy={busy === 'answer'}
                onClick={() => void answer({ from: 'sent', to: 'rejected' })}
              >
                {t('quotes.detail.reject')}
              </ActionButton>
            </>
          )}
          {status === 'accepted' && (
            <>
              {undoButton}
              {copyButton(false)}
            </>
          )}
          {status === 'rejected' && (
            <>
              {copyButton(true)}
              {undoButton}
            </>
          )}
          {status !== 'accepted' && status !== 'rejected' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={more} label={t('quotes.detail.more')}>
                  <Ellipsis className="size-5" aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                onCloseAutoFocus={(event) => {
                  // The question asked from the menu has the focus, not the menu's button.
                  if (question.current === null) return;
                  event.preventDefault();
                  question.current.focus();
                }}
              >
                <DropdownMenuItem onSelect={() => void copy()}>
                  <Copy className="menu-item-icon" aria-hidden="true" />
                  {t('quotes.detail.copy')}
                </DropdownMenuItem>
                {status === 'draft' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="menu-item-danger" onSelect={() => ask('delete')}>
                      <Trash2 className="menu-item-icon" aria-hidden="true" />
                      {t('quotes.detail.delete')}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={message.tone === 'alert' ? 'form-alert' : 'form-notice'}
          role={message.tone === 'alert' ? 'alert' : 'status'}
        >
          {textOf(message)}
        </p>
      )}

      {asking !== undefined && (
        <section className="card members-card project-question" aria-labelledby="quote-question">
          <h3 id="quote-question" ref={question} tabIndex={-1} className="members-card-title">
            {
              {
                send: t('quotes.detail.sendTitle'),
                acceptExpired: t('quotes.detail.expiredTitle'),
                delete: t('quotes.detail.deleteTitle'),
              }[asking]
            }
          </h3>
          <p className="members-card-intro">
            {
              {
                send: t('quotes.detail.sendBody'),
                acceptExpired: t('quotes.detail.expiredBody', {
                  date: quote.validUntil === null ? '' : formatDay(quote.validUntil, language),
                }),
                delete: t('quotes.detail.deleteBody'),
              }[asking]
            }
          </p>
          <div className="button-row">
            {asking === 'send' && (
              <button
                type="button"
                className="button-primary"
                aria-busy={busy === 'send'}
                onClick={() => void send(quote.totals?.total ?? 0, quote.updatedAt)}
              >
                {busy === 'send' ? t('quotes.detail.sending') : t('quotes.detail.send')}
              </button>
            )}
            {asking === 'acceptExpired' && (
              <button
                type="button"
                className="button-primary"
                aria-busy={busy === 'answer'}
                onClick={() => void answer({ from: 'sent', to: 'accepted' })}
              >
                {t('quotes.detail.accept')}
              </button>
            )}
            {asking === 'delete' && (
              <button
                type="button"
                className="button-primary button-danger"
                aria-busy={busy === 'delete'}
                onClick={() => void remove()}
              >
                {busy === 'delete' ? t('quotes.detail.deleting') : t('quotes.detail.deleteConfirm')}
              </button>
            )}
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setAsking(undefined);
                // Back to the button it was asked from.
                (asking === 'delete' ? more : mainButton).current?.focus();
              }}
            >
              {asking === 'delete' ? t('quotes.detail.keep') : t('quotes.detail.notYet')}
            </button>
          </div>
        </section>
      )}

      {isMissing && (
        <section className="card members-card" aria-labelledby="quote-missing">
          <h3 id="quote-missing" ref={missingTitle} tabIndex={-1} className="members-card-title">
            {t('quotes.detail.missingTitle')}
          </h3>
          {missing.quote.length > 0 && (
            <div className="sale-missing-part">
              <p className="members-card-intro">{t('quotes.detail.missingIntro')}</p>
              <ul className="sale-missing-list">
                {missing.quote.map((gap) => (
                  <li key={gap}>{t(`sales.gaps.${gap}`)}</li>
                ))}
              </ul>
              <Link to={editQuoteHref(workspace, id)} state={opened} className="text-link">
                {t('quotes.detail.missingQuote')}
              </Link>
            </div>
          )}
          {missing.company.length > 0 && (
            <div className="sale-missing-part">
              <p className="members-card-intro">
                {can(session.role, 'company:manage')
                  ? t('quotes.detail.missingDetails')
                  : t('quotes.detail.missingOwner', { company })}
              </p>
              <ul className="sale-missing-list">
                {missing.company.map((field) => (
                  <li key={field}>
                    <bdi>{fieldLabel(t, country, field)}</bdi>
                  </li>
                ))}
              </ul>
              {can(session.role, 'company:manage') && (
                <Link to={companySettingsHref(workspace)} className="text-link">
                  {t('quotes.detail.missingCompany')}
                </Link>
              )}
            </div>
          )}
        </section>
      )}

      {status === 'draft' && <p className="members-intro">{t('quotes.detail.preview')}</p>}
      <QuoteDocument quote={quote} country={country} />

      <div className="customer-dates">
        <p>
          {quote.createdBy === null
            ? t('quotes.detail.createdByFormer', { date: dayOf(quote.createdAt) })
            : t('quotes.detail.createdBy', {
                name: quote.createdBy,
                date: dayOf(quote.createdAt),
              })}
        </p>
        {quote.sentOn !== null && (
          <p>
            {quote.sentBy === null
              ? t('quotes.detail.sentByFormer', { date: formatDay(quote.sentOn, language) })
              : t('quotes.detail.sentBy', {
                  name: quote.sentBy,
                  date: formatDay(quote.sentOn, language),
                })}
          </p>
        )}
        {quote.answeredOn !== null && (
          <p>
            {status === 'rejected'
              ? t('quotes.detail.rejectedOn', { date: formatDay(quote.answeredOn, language) })
              : t('quotes.detail.acceptedOn', { date: formatDay(quote.answeredOn, language) })}
          </p>
        )}
      </div>
    </div>
  );
}

/** Whom it's for, by the name they have now, or the one it was sent to if they were deleted. */
function QuoteFor({ quote, workspace }: { quote: Quote; workspace: string }) {
  const { t } = useTranslation();
  if (quote.customer !== null) {
    return (
      <Link className="customer-link" to={customerHref(workspace, quote.customer.id)}>
        <bdi>{quote.customer.name}</bdi>
      </Link>
    );
  }
  return quote.buyer === null ? (
    <span className="staff-empty">{t('quotes.detail.noCustomer')}</span>
  ) : (
    <bdi>{quote.buyer.name}</bdi>
  );
}

interface ActionButtonProps {
  icon: LucideIcon;
  /** The next step: the page's one filled button. */
  main?: boolean;
  busy: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  children: string;
}

function ActionButton({
  icon: Icon,
  main = false,
  busy,
  buttonRef,
  onClick,
  children,
}: ActionButtonProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={main ? 'button-primary' : 'button-secondary'}
      aria-busy={busy}
      onClick={onClick}
    >
      <Icon className="button-icon" aria-hidden="true" />
      {children}
    </button>
  );
}

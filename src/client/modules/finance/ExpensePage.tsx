// One expense, at /c/<workspace>/expenses/<id> (SPEC-finance §4, §5, §7, §14, T50): the receipt next to
// the facts, and the next step as the one filled button.
// - The server says what the reader can do with it now, and checks each action again (ADM-1).
// - Every action names the version on the page. If someone changed it meanwhile, nothing is done, and
//   the page shows how it looks now.
import {
  CircleCheck,
  CircleX,
  Copy,
  Ellipsis,
  FileX,
  HandCoins,
  Pencil,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { ExpenseAction } from '../../../shared/finance/approval.ts';
import type { Expense } from '../../../shared/finance/expense.ts';
import { dayIn } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { formatMoney, formatRate } from '../../../shared/sales/amounts.ts';
import {
  ActionButton,
  BackLink,
  DayQuestion,
  PageMessage,
  Question,
} from '../../components/PageParts.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { usePageActions } from '../../components/usePageActions.ts';
import { NotLoaded } from '../../components/useLoaded.tsx';
import { apart, asWritten } from '../../lib/apart.ts';
import { api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { Money } from '../sales/Money.tsx';
import { ReasonQuestion } from './ExpenseQuestions.tsx';
import { ExpenseStanding } from './ExpenseStanding.tsx';
import { ExpenseTags } from './ExpenseTags.tsx';
import {
  backToExpenses,
  editExpenseHref,
  newExpenseHref,
  type ExpensesState,
  type ExpenseState,
} from './paths.ts';
import {
  receiptProblemOf,
  sendReceipt,
  unsentReceipt,
  type PickedReceipt,
  type ReceiptProblem,
} from './receipt-file.ts';
import { ReceiptField, ReceiptOf } from './ReceiptParts.tsx';

/** Everything the page can say, besides that something failed. */
type Said =
  | NonNullable<ExpenseState['done']>
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'repaid'
  | 'unrepaid'
  | 'receiptAdded'
  | 'meanwhile';

type Asked = 'delete' | 'reject' | 'cancel' | 'repay';
type Doing = 'approve' | 'receipt' | 'undo' | Asked;

const problems: Partial<Record<string, Said>> = {
  CHANGED_MEANWHILE: 'meanwhile',
  EXPENSE_LOCKED: 'meanwhile',
};

/** Each one starts afresh: a notification can lead straight from one to another. */
export default function ExpensePage() {
  const { id } = useParams();
  return <OneExpense key={id} />;
}

function OneExpense() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const { list } = (useLocation().state ?? {}) as ExpenseState;
  const path = `/api/c/${encodeURIComponent(workspace)}/expenses/${encodeURIComponent(id)}`;
  const page = usePageActions<Expense, Said, Doing, Asked>(path, problems);
  const { load, data: expense, message, busy, act, ask, asking } = page;
  const more = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);

  const pageName = expense?.supplier ?? t('platform.modules.expenses.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  const backTo = backToExpenses(workspace, list);
  const back = <BackLink {...backTo}>{t('expenses.back')}</BackLink>;
  if (expense === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={page.retry} back={back} of="expenses" />;
  }
  const { country } = session.workspace;
  const { status, amount, vat, paidBy, updatedAt } = expense;
  const money = (minor: number) => formatMoney(minor, country, language);
  const may = (action: ExpenseAction) => expense.actions.includes(action);
  const opened: ExpenseState = list === undefined ? {} : { list };

  const said: Record<Said | 'failed', string> = {
    added: status === 'waiting' ? t('expenses.detail.wasSent') : t('expenses.detail.wasAdded'),
    addedWithoutReceipt: t('expenses.detail.wasAddedWithoutReceipt'),
    saved: t('projects.detail.wasSaved'),
    sentAgain: t('expenses.detail.wasSentAgain'),
    approved: t('expenses.detail.wasApproved'),
    rejected: t('expenses.detail.wasRejected'),
    cancelled: t('expenses.detail.wasCancelled'),
    repaid: t('expenses.detail.wasRepaid'),
    unrepaid: t('expenses.detail.wasUnrepaid'),
    receiptAdded: t('expenses.detail.wasReceiptAdded'),
    meanwhile: t('expenses.detail.meanwhile'),
    failed: t('sales.detail.actionFailed'),
  };

  /** Does something with the version on the page, and shows what became of it. */
  const decide = (what: Doing, done: Said, work: () => Promise<Expense>) =>
    act(what, async () => {
      page.set(await work());
      page.say(done);
      return undefined;
    });
  const approve = () =>
    decide('approve', 'approved', () => api.post<Expense>(`${path}/approve`, { updatedAt }));
  const reject = (reason: string) =>
    decide('reject', 'rejected', () => api.post<Expense>(`${path}/reject`, { updatedAt, reason }));
  const cancel = (reason: string) =>
    decide('cancel', 'cancelled', () => api.post<Expense>(`${path}/cancel`, { updatedAt, reason }));
  const repay = (repaidOn: string) =>
    decide('repay', 'repaid', () => api.put<Expense>(`${path}/repayment`, { updatedAt, repaidOn }));
  const undoRepayment = () =>
    decide('undo', 'unrepaid', () =>
      api.delete<Expense>(`${path}/repayment?updatedAt=${encodeURIComponent(updatedAt)}`),
    );
  const remove = () =>
    act('delete', async () => {
      await api.delete(`${path}?updatedAt=${encodeURIComponent(updatedAt)}`);
      void navigate(backTo.to, {
        replace: true,
        state: { ...backTo.state, deleted: true } satisfies ExpensesState,
      });
      return undefined;
    });
  const stopAsking = () => {
    page.stopAsking();
    (more.current ?? mainButton.current)?.focus();
  };

  const isCorrected = status === 'rejected';
  const change = may('change') && (
    <Link
      to={editExpenseHref(workspace, id)}
      state={opened}
      className={isCorrected ? 'button-primary' : 'button-secondary'}
    >
      <Pencil className="button-icon" aria-hidden="true" />
      {isCorrected ? t('expenses.detail.correct') : t('sales.detail.edit')}
    </Link>
  );
  const isMenuNeeded = may('delete') || may('cancel') || may('undoRepayment');

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{expense.supplier}</bdi>
          </h2>
          <div className="customer-kind project-status">
            <ExpenseTags expense={{ ...expense, hasReceipt: expense.receipt !== null }} />
          </div>
        </div>
        <div className="customer-actions">
          {may('approve') && (
            <ActionButton
              icon={CircleCheck}
              main
              buttonRef={mainButton}
              busy={busy === 'approve'}
              onClick={() => void approve()}
            >
              {t('expenses.detail.approve')}
            </ActionButton>
          )}
          {may('reject') && (
            <ActionButton icon={CircleX} busy={busy === 'reject'} onClick={() => ask('reject')}>
              {t('expenses.detail.reject')}
            </ActionButton>
          )}
          {may('repay') && (
            <ActionButton
              icon={HandCoins}
              main
              buttonRef={mainButton}
              busy={busy === 'repay'}
              onClick={() => ask('repay')}
            >
              {t('expenses.repay.mark')}
            </ActionButton>
          )}
          {change}
          {may('copy') && (
            <Link to={newExpenseHref(workspace, id)} state={opened} className="button-primary">
              <Copy className="button-icon" aria-hidden="true" />
              {t('expenses.detail.copy')}
            </Link>
          )}
          {isMenuNeeded && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={more} label={t('expenses.detail.more')}>
                  <Ellipsis className="size-5" aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                onCloseAutoFocus={(event) => {
                  // The question asked from the menu has the focus, not the menu's button.
                  if (page.question.current === null) return;
                  event.preventDefault();
                  page.question.current.focus();
                }}
              >
                {may('undoRepayment') && (
                  <>
                    <DropdownMenuItem onSelect={() => void undoRepayment()}>
                      <Undo2 className="menu-item-icon" aria-hidden="true" />
                      {t('expenses.repay.undo')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                {may('cancel') && (
                  <DropdownMenuItem className="menu-item-danger" onSelect={() => ask('cancel')}>
                    <FileX className="menu-item-icon" aria-hidden="true" />
                    {t('expenses.detail.cancel')}
                  </DropdownMenuItem>
                )}
                {may('delete') && (
                  <DropdownMenuItem className="menu-item-danger" onSelect={() => ask('delete')}>
                    <Trash2 className="menu-item-icon" aria-hidden="true" />
                    {t('sales.detail.delete')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {message !== undefined && (
        <PageMessage
          tone={message.what === 'addedWithoutReceipt' ? 'alert' : message.tone}
          boxRef={page.messageBox}
        >
          {said[message.what]}
        </PageMessage>
      )}

      {asking === 'delete' && (
        <Question
          titleRef={page.question}
          title={t('expenses.detail.deleteTitle')}
          text={t('expenses.detail.deleteBody')}
          yes={busy === 'delete' ? t('sales.detail.deleting') : t('expenses.detail.deleteConfirm')}
          no={t('sales.detail.keep')}
          busy={busy === 'delete'}
          danger
          onYes={() => void remove()}
          onNo={stopAsking}
        />
      )}
      {(asking === 'reject' || asking === 'cancel') && (
        <ReasonQuestion
          key={asking}
          of={asking}
          titleRef={page.question}
          busy={busy === asking}
          onAnswer={(reason) => void (asking === 'reject' ? reject(reason) : cancel(reason))}
          onCancel={stopAsking}
        />
      )}
      {asking === 'repay' && (
        <DayQuestion
          titleRef={page.question}
          title={t('expenses.repay.title')}
          text={
            paidBy.payer === 'person' && paidBy.person !== null
              ? t('expenses.repay.text', {
                  amount: apart(money(amount)),
                  name: asWritten(paidBy.person.name),
                })
              : t('expenses.repay.textFormer', { amount: apart(money(amount)) })
          }
          label={t('expenses.repay.day')}
          days={{
            from: expense.spentOn,
            to: dayIn(getJurisdiction(country).timeZone, new Date()),
          }}
          save={t('expenses.repay.mark')}
          busy={busy === 'repay'}
          onEnter={(day) => void repay(day)}
          onCancel={stopAsking}
        />
      )}

      <ExpenseStanding expense={expense} />

      <div className="expense-parts">
        <section className="card members-card" aria-labelledby="expense-about">
          <h3 id="expense-about" className="members-card-title">
            {t('expenses.detail.about')}
          </h3>
          <dl className="customer-details">
            <div className="customer-detail">
              <dt>{t('expenses.list.amount')}</dt>
              <dd className="expense-amount">
                <Money>{money(amount)}</Money>
              </dd>
            </div>
            <div className="customer-detail">
              <dt>{t('expenses.form.vat')}</dt>
              <dd>
                {vat === null ? (
                  t('expenses.form.noVat')
                ) : (
                  <Money>
                    {money(vat.vat)} ({formatRate(vat.basisPoints, language)})
                  </Money>
                )}
              </dd>
            </div>
            {vat !== null && (
              <div className="customer-detail">
                <dt>{t('expenses.detail.net')}</dt>
                <dd>
                  <Money>{money(vat.net)}</Money>
                </dd>
              </div>
            )}
            <div className="customer-detail">
              <dt>{t('expenses.form.spentOn')}</dt>
              <dd>{formatDay(expense.spentOn, language)}</dd>
            </div>
            <div className="customer-detail">
              <dt>{t('expenses.list.paidBy')}</dt>
              <dd>
                {paidBy.payer === 'company' ? (
                  t('expenses.company')
                ) : (
                  <bdi>{paidBy.person?.name ?? t('notifications.formerMember')}</bdi>
                )}
              </dd>
            </div>
          </dl>
          <h4 className="calendar-notes-title">{t('expenses.form.description')}</h4>
          <p className="note-body project-text" dir="auto">
            {expense.description}
          </p>
          <History expense={expense} />
        </section>

        <section className="card members-card" aria-labelledby="expense-receipt">
          <h3 id="expense-receipt" className="members-card-title">
            {t('expenses.receipt.title')}
          </h3>
          {expense.receipt !== null && <ReceiptOf key={updatedAt} expense={expense} path={path} />}
          {expense.receipt === null && !may('addReceipt') && (
            <p className="members-card-intro">{t('expenses.receipt.none')}</p>
          )}
          {expense.receipt === null && may('addReceipt') && !isCorrected && (
            <AddReceipt
              expense={expense}
              onSend={async (receipt) => {
                let problem: ReceiptProblem | undefined;
                await act('receipt', async () => {
                  try {
                    page.set(await sendReceipt(path, updatedAt, receipt));
                    unsentReceipt.forget();
                    page.say('receiptAdded');
                  } catch (error) {
                    problem = receiptProblemOf(error);
                    // Only what's about the file itself is said next to it.
                    if (problem === 'failed') throw error;
                  }
                  return undefined;
                });
                return problem;
              }}
            />
          )}
          {expense.receipt === null && isCorrected && (
            <p className="members-card-intro">{t('expenses.receipt.none')}</p>
          )}
        </section>
      </div>
    </div>
  );
}

/** Adding the one that's missing: seen first, since an approved expense can't get another. */
function AddReceipt({
  expense: { id, status },
  onSend,
}: {
  expense: Expense;
  onSend: (receipt: PickedReceipt) => Promise<ReceiptProblem | undefined>;
}) {
  const { t } = useTranslation();
  // One that didn't go through with the expense is still here, so a photo isn't taken twice.
  const [picked, setPicked] = useState(() => unsentReceipt.of(id)?.receipt);
  const [problem, setProblem] = useState(() => unsentReceipt.of(id)?.problem);
  const [isSending, setIsSending] = useState(false);

  async function send(receipt: PickedReceipt): Promise<void> {
    if (isSending) return;
    setProblem(undefined);
    setIsSending(true);
    setProblem(await onSend(receipt));
    setIsSending(false);
  }

  return (
    <>
      <p className="members-card-intro">
        {status === 'approved' ? t('expenses.receipt.noneApproved') : t('expenses.receipt.noneYet')}
      </p>
      <ReceiptField
        id={`receipt-of-${id}`}
        picked={picked}
        problem={problem}
        onPick={(receipt) => {
          unsentReceipt.forget();
          setPicked(receipt);
          setProblem(undefined);
        }}
        onProblem={setProblem}
        onRemove={() => {
          unsentReceipt.forget();
          setPicked(undefined);
          setProblem(undefined);
        }}
      />
      {picked !== undefined && (
        <div className="button-row">
          <button
            type="button"
            className="button-primary"
            aria-busy={isSending}
            onClick={() => void send(picked)}
          >
            {isSending ? t('expenses.receipt.sending') : t('expenses.receipt.send')}
          </button>
        </div>
      )}
    </>
  );
}

/** Who did what with it, and when. */
function History({ expense }: { expense: Expense }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { enteredBy, enteredAt, decided, status, cancelled, repaidOn, repaidBy, receipt } = expense;
  const day = (moment: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(moment));
  const line = (
    what: 'entered' | 'approved' | 'rejected' | 'cancelled' | 'receipt',
    person: { name: string } | null,
    at: string,
  ) =>
    person === null
      ? t(`expenses.history.${what}Former`, { date: day(at) })
      : t(`expenses.history.${what}`, { name: asWritten(person.name), date: day(at) });
  return (
    <div className="customer-dates">
      <span>{line('entered', enteredBy, enteredAt)}</span>
      {receipt !== null && <span>{line('receipt', receipt.added.person, receipt.added.at)}</span>}
      {decided !== null && (
        <span>
          {line(status === 'rejected' ? 'rejected' : 'approved', decided.person, decided.at)}
        </span>
      )}
      {cancelled !== null && <span>{line('cancelled', cancelled.person, cancelled.at)}</span>}
      {repaidOn !== null && (
        <span>
          {repaidBy === null
            ? t('expenses.history.repaidFormer')
            : t('expenses.history.repaid', { name: asWritten(repaidBy.name) })}
        </span>
      )}
    </div>
  );
}

// Entering an expense and changing it (SPEC-finance §3, §6, §7, §14, T50), at /c/<workspace>/expenses/new
// and …/expenses/<id>/edit: one form, which starts with the receipt. A new one can start as the copy of
// a cancelled one, with the same receipt.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - The expense is saved first and then its receipt, so nothing typed is lost when a photo doesn't get
//   through. Its page then says so and still has the photo.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { dayIn } from '../../../shared/days.ts';
import { startsApproved } from '../../../shared/finance/approval.ts';
import {
  earliestExpenseDay,
  maxDescriptionLength,
  maxExpenseAmount,
  maxSupplierLength,
  type Expense,
  type ExpenseBasis,
  type ExpenseInput,
  type ExpenseSave,
} from '../../../shared/finance/expense.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { formatMoney, formatRate } from '../../../shared/sales/amounts.ts';
import { DateField, SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { Blocked, NotLoaded, useLoaded, type Loaded } from '../../components/useLoaded.tsx';
import { apart, asWritten } from '../../lib/apart.ts';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { fieldCodesFromServer } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import {
  byCompany,
  checkExpense,
  copyOfExpense,
  draftOfExpense,
  formCodesOf,
  needsInvoice,
  newExpense,
  noVat,
  payerChoices,
  rateOf,
  ratesFor,
  sameExpense,
  vatOf,
  type ExpenseCodes,
  type ExpenseContext,
  type ExpenseDraft,
  type ExpenseField,
} from './expense-draft.ts';
import { backToExpenses, expenseHref, type ExpenseState } from './paths.ts';
import {
  receiptProblemOf,
  removeReceipt,
  sendReceipt,
  unsentReceipt,
  type PickedReceipt,
  type ReceiptProblem,
} from './receipt-file.ts';
import { ReceiptField } from './ReceiptParts.tsx';

type Problem = 'failed' | 'conflict' | 'locked';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder: readonly ExpenseField[] = [
  'amount',
  'vat',
  'spentOn',
  'supplier',
  'payer',
  'description',
];

/** A longer text can be pasted, and is then said to be too long rather than cut without a word. */
const roomToPaste = maxDescriptionLength * 10;

const expensesPath = (workspace: string) => `/api/c/${encodeURIComponent(workspace)}/expenses`;

export default function ExpenseFormPage() {
  const { workspace = '', id } = useParams();
  const [query] = useSearchParams();
  const from = query.get('from');
  if (id !== undefined) return <WithExpense key={id} {...{ workspace, id }} />;
  if (from !== null) return <WithExpense key={from} {...{ workspace, id: from }} isCopy />;
  return <NewExpense workspace={workspace} />;
}

function BackToExpenses({ workspace }: { workspace: string }) {
  const { t } = useTranslation();
  const { list } = (useLocation().state ?? {}) as ExpenseState;
  const { to, state } = backToExpenses(workspace, list);
  return (
    <Link to={to} state={state} className="text-link">
      {t('expenses.back')}
    </Link>
  );
}

function NewExpense({ workspace }: { workspace: string }) {
  const basis = useLoaded<ExpenseBasis>(`${expensesPath(workspace)}/basis`);
  if (basis.data === undefined) {
    return <NotLoaded {...basis} back={<BackToExpenses workspace={workspace} />} of="expenses" />;
  }
  return <ExpenseForm workspace={workspace} basis={basis} rules={basis.data} />;
}

/** The one to change, or the cancelled one to copy. */
function WithExpense({
  workspace,
  id,
  isCopy = false,
}: {
  workspace: string;
  id: string;
  isCopy?: boolean;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const basis = useLoaded<ExpenseBasis>(`${expensesPath(workspace)}/basis`);
  const loaded = useLoaded<Expense>(`${expensesPath(workspace)}/${encodeURIComponent(id)}`);
  const { data: expense } = loaded;
  if (expense === undefined || loaded.load !== 'ready' || basis.data === undefined) {
    // The expense's own answer says most: whether it's there at all.
    const waiting = expense === undefined || loaded.load !== 'ready' ? loaded : basis;
    return <NotLoaded {...waiting} back={<BackToExpenses workspace={workspace} />} of="expenses" />;
  }
  if (!expense.actions.includes(isCopy ? 'copy' : 'change')) {
    return (
      <Blocked
        title={t('expenses.form.noAccessTitle')}
        text={isCopy ? t('expenses.form.noCopy') : t('expenses.form.noAccess')}
      >
        <Link
          to={expenseHref(workspace, id)}
          state={location.state as unknown}
          className="button-secondary"
        >
          {t('expenses.form.open')}
        </Link>
      </Blocked>
    );
  }
  return (
    <ExpenseForm
      workspace={workspace}
      basis={basis}
      rules={basis.data}
      source={{ expense, loaded, isCopy }}
    />
  );
}

interface ExpenseFormProps {
  workspace: string;
  basis: Loaded<ExpenseBasis>;
  rules: ExpenseBasis;
  /** What it starts from. Left out for a new one. */
  source?: { expense: Expense; loaded: Loaded<Expense>; isCopy: boolean };
}

function ExpenseForm({ workspace, basis, rules, source }: ExpenseFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const navigate = useNavigate();
  const { list } = (useLocation().state ?? {}) as ExpenseState;
  const id = useId();
  const { country, name: company } = session.workspace;
  const approves = can(session.role, 'expenses:approve');
  const today = dayIn(getJurisdiction(country).timeZone, new Date());
  const context: ExpenseContext = {
    country,
    smallBusinessExempt: rules.smallBusinessExempt,
    today,
    language,
  };
  /** The one being changed. A copy is a new one. */
  const existing = source?.isCopy === false ? source.expense : undefined;
  const pathOf = (one: string) => `${expensesPath(workspace)}/${encodeURIComponent(one)}`;

  const [original, setOriginal] = useState(() => {
    if (source === undefined) return newExpense(context, approves);
    if (source.isCopy) return copyOfExpense(source.expense, rules, context);
    return draftOfExpense(source.expense, context);
  });
  const [draft, setDraft] = useState(original);
  /** What's saved, as far as this form knows: sending a receipt makes a new version of it. */
  const version = useRef(existing?.updatedAt ?? '');
  const [picked, setPicked] = useState<PickedReceipt | undefined>();
  const [isRemoved, setIsRemoved] = useState(false);
  const [receiptProblem, setReceiptProblem] = useState<ReceiptProblem | undefined>();
  const [errors, setErrors] = useState<ExpenseCodes>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [isNowCurrent, setIsNowCurrent] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once a save has gone through, so leaving for the expense's page doesn't ask.
  const saved = useRef(false);

  let heading = t('expenses.list.add');
  if (existing !== undefined) {
    heading = t('tasks.form.editTitle', { title: asWritten(existing.supplier) });
  } else if (source !== undefined) heading = t('expenses.form.copyTitle');
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  // Once it has its answer, there's no saving what was typed, so nothing is asked about it.
  const isLocked = problem === 'locked';
  const unsaved = useCallback(
    () =>
      !saved.current &&
      !isLocked &&
      (picked !== undefined || isRemoved || !sameExpense(draft, original)),
    [draft, original, picked, isRemoved, isLocked],
  );

  const kept: ExpenseState = list === undefined ? {} : { list };
  const back =
    source === undefined
      ? backToExpenses(workspace, list)
      : { to: expenseHref(workspace, source.expense.id), state: kept };
  const hasReceipt = !isRemoved && source !== undefined && source.expense.receipt !== null;

  function change(part: Partial<ExpenseDraft>): void {
    setDraft((was) => ({ ...was, ...part }));
    setIsNowCurrent(false);
    setErrors((was) => {
      const rest = { ...was };
      for (const field of Object.keys(part) as ExpenseField[]) delete rest[field];
      // Which rates there are depends on the day.
      if (part.spentOn !== undefined) delete rest.vat;
      return rest;
    });
  }

  function showErrors(codes: ExpenseCodes | undefined): void {
    setErrors(codes ?? {});
    const wrong = fieldOrder.find((field) => codes?.[field] !== undefined);
    if (wrong === undefined) setProblem('failed');
    else document.getElementById(`${id}-${wrong}`)?.focus();
  }

  async function refused(error: unknown): Promise<void> {
    if (!(error instanceof ApiError)) setProblem('failed');
    else if (error.status === 401) basis.sessionEnded();
    else if (error.status === 404 && existing !== undefined) source?.loaded.gone();
    else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
    else if (error.code === 'EXPENSE_LOCKED' && existing !== undefined) setProblem('locked');
    else if (error.status === 422) {
      // Someone chosen has left, or the company's VAT has changed: the choices are brought up to date.
      const codes = formCodesOf(fieldCodesFromServer(error.fields));
      if (codes?.payer !== undefined || codes?.vat !== undefined) {
        basis.set(await api.get<ExpenseBasis>(`${expensesPath(workspace)}/basis`));
      }
      showErrors(codes);
    } else setProblem('failed');
  }

  function leaveFor(expenseId: string, done: NonNullable<ExpenseState['done']>): void {
    saved.current = true;
    void navigate(expenseHref(workspace, expenseId), {
      replace: true,
      state: { ...kept, done } satisfies ExpenseState,
    });
  }

  type Details = Omit<ExpenseInput, 'receiptFrom'>;

  async function add(details: Details): Promise<void> {
    const added = await api.post<Expense>(expensesPath(workspace), {
      ...details,
      receiptFrom: picked === undefined && hasReceipt ? source.expense.id : null,
    } satisfies ExpenseInput);
    if (picked === undefined) return leaveFor(added.id, 'added');
    try {
      await sendReceipt(pathOf(added.id), added.updatedAt, picked);
      leaveFor(added.id, 'added');
    } catch (error) {
      // The expense is saved, so its own page is where the receipt is tried again.
      unsentReceipt.keep(added.id, picked, receiptProblemOf(error));
      leaveFor(added.id, 'addedWithoutReceipt');
    }
  }

  async function saveChanges(before: Expense, details: Details): Promise<void> {
    const path = pathOf(before.id);
    // The receipt goes first: if it's refused, the rest is still here to be saved with another one.
    if (picked !== undefined || (isRemoved && before.receipt !== null)) {
      try {
        const now =
          picked === undefined
            ? await removeReceipt(path, version.current)
            : await sendReceipt(path, version.current, picked);
        version.current = now.updatedAt;
        source?.loaded.set(now);
        setPicked(undefined);
        setIsRemoved(false);
      } catch (error) {
        const about = receiptProblemOf(error);
        if (about === 'failed') throw error;
        setReceiptProblem(about);
        document.getElementById(`${id}-receipt`)?.focus();
        return;
      }
    }
    const body: ExpenseSave = { ...details, updatedAt: version.current };
    const now = await api.put<Expense>(path, body);
    const isSentAgain = before.status === 'rejected' && now.status === 'waiting';
    leaveFor(before.id, isSentAgain ? 'sentAgain' : 'saved');
  }

  async function save(): Promise<void> {
    if (isBusy) return;
    setProblem(undefined);
    setIsNowCurrent(false);
    const checked = checkExpense(draft, context);
    if (!checked.ok) {
      showErrors(checked.codes);
      return;
    }
    setErrors({});
    setReceiptProblem(undefined);
    setIsBusy(true);
    try {
      await (existing === undefined
        ? add(checked.details)
        : saveChanges(existing, checked.details));
    } catch (error) {
      await refused(error).catch(() => setProblem('failed'));
    } finally {
      setIsBusy(false);
    }
  }

  async function takeCurrent(expense: Expense): Promise<void> {
    setIsBusy(true);
    try {
      const [now, current] = await Promise.all([
        api.get<ExpenseBasis>(`${expensesPath(workspace)}/basis`),
        api.get<Expense>(pathOf(expense.id)),
      ]);
      const taken = draftOfExpense(current, context);
      version.current = current.updatedAt;
      setOriginal(taken);
      setDraft(taken);
      setPicked(undefined);
      setIsRemoved(false);
      setReceiptProblem(undefined);
      setErrors({});
      setProblem(undefined);
      setIsNowCurrent(true);
      basis.set(now);
      source?.loaded.set(current);
    } catch (error) {
      await refused(error).catch(() => setProblem('failed'));
    } finally {
      setIsBusy(false);
    }
  }

  const money = (minor: number) => formatMoney(minor, country, language);
  const count = new Intl.NumberFormat(language);
  function errorOf(field: ExpenseField): string | undefined {
    const code = errors[field];
    switch (code) {
      case undefined:
        return undefined;
      case 'day':
      case 'future':
      case 'missing':
      case 'choose':
      case 'invalid':
        return t(`expenses.form.errors.${code}`);
      case 'amount':
        return t('expenses.form.errors.amount', { max: apart(money(maxExpenseAmount)) });
      case 'too-old':
        return t('expenses.form.errors.tooOld', {
          date: formatDay(earliestExpenseDay(country, today), language),
        });
      case 'too-long':
        return t('expenses.form.errors.tooLong', {
          max: count.format(field === 'supplier' ? maxSupplierLength : maxDescriptionLength),
        });
      case 'not-offered':
        return t('expenses.form.errors.notOffered');
      case 'not-found':
      case 'inactive':
        return t('expenses.form.errors.person');
    }
  }

  const rates = ratesFor(draft.spentOn, context);
  const vat = vatOf(draft, context);
  let vatHint = t('expenses.form.vatHint');
  if (rules.smallBusinessExempt) {
    vatHint = t('expenses.form.exempt', { company: asWritten(company) });
  } else if (rates.length === 0) vatHint = t('expenses.form.noRates');

  // People are named by their membership here, and so is whoever asks.
  const isApprovedAtOnce =
    draft.payer !== '' &&
    startsApproved(
      { userId: rules.me, role: session.role },
      draft.payer === byCompany ? null : draft.payer,
    );
  let action = isApprovedAtOnce ? t('expenses.form.save') : t('expenses.form.send');
  if (existing?.status === 'waiting') action = t('projects.form.save');
  if (existing?.status === 'rejected') action = t('expenses.form.sendAgain');

  const paidBy = source?.expense.paidBy;
  const current = !source?.isCopy && paidBy?.payer === 'person' ? paidBy.person : null;
  const people = useMemo(
    () => payerChoices(rules.people, current, language),
    [rules, current, language],
  );

  return (
    <div className="members-page customer-form expense-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">{heading}</h2>
        {source?.isCopy === true && <p className="members-intro">{t('expenses.form.copyIntro')}</p>}
        {existing?.status === 'rejected' && (
          <p className="members-intro">{t('expenses.form.correctIntro')}</p>
        )}
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>{problem === 'failed' ? t('projects.form.failed') : t(`expenses.form.${problem}`)}</p>
          {problem === 'conflict' && existing !== undefined && (
            <button
              type="button"
              className="button-secondary"
              disabled={isBusy}
              onClick={() => void takeCurrent(existing)}
            >
              {t('projects.form.showCurrent')}
            </button>
          )}
          {isLocked && (
            <Link {...back} className="button-secondary">
              {t('expenses.form.open')}
            </Link>
          )}
        </div>
      )}
      {isNowCurrent && (
        <p className="form-notice" role="status">
          {t('projects.form.nowCurrent')}
        </p>
      )}

      <form
        className="customer-form-parts"
        noValidate
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="expense-form-parts">
          <section className="card members-card" aria-labelledby={`${id}-receipt-title`}>
            <h3 id={`${id}-receipt-title`} className="members-card-title">
              {t('expenses.receipt.title')}
            </h3>
            <ReceiptField
              id={`${id}-receipt`}
              picked={picked}
              current={
                hasReceipt
                  ? { expense: source.expense, path: pathOf(source.expense.id) }
                  : undefined
              }
              problem={receiptProblem}
              onPick={(receipt) => {
                setPicked(receipt);
                setReceiptProblem(undefined);
                setIsNowCurrent(false);
              }}
              onProblem={setReceiptProblem}
              onRemove={() => {
                // Taking back a new one leaves the one it already had.
                if (picked === undefined) setIsRemoved(true);
                setPicked(undefined);
                setReceiptProblem(undefined);
                setIsNowCurrent(false);
              }}
            />
          </section>

          <section className="card members-card" aria-labelledby={`${id}-about-title`}>
            <h3 id={`${id}-about-title`} className="members-card-title">
              {t('expenses.detail.about')}
            </h3>
            <div className="company-fields leave-fields">
              <TextField
                id={`${id}-amount`}
                label={t('expenses.form.amount')}
                hint={t('expenses.form.amountHint')}
                value={draft.amount}
                error={errorOf('amount')}
                inputMode="decimal"
                maxLength={20}
                ltr
                onChange={(amount) => change({ amount })}
              />
              <SelectField<string>
                id={`${id}-vat`}
                label={t('expenses.form.vat')}
                hint={vatHint}
                // The one chosen may not be there on another day. It comes back with that day.
                value={draft.vat === noVat ? noVat : (rateOf(draft, context) ?? '')}
                error={errorOf('vat')}
                {...(rules.smallBusinessExempt ? {} : { placeholder: t('company.choose') })}
                options={[
                  ...rates.map((rate) => ({
                    value: rate.id,
                    label: formatRate(rate.basisPoints, language),
                  })),
                  { value: noVat, label: t('expenses.form.noVat') },
                ]}
                onChange={(chosen) => change({ vat: chosen })}
              />
              <div className="field-wide expense-vat" role="status">
                {vat !== null && (
                  <p>
                    {t('expenses.form.preview', {
                      vat: apart(money(vat.vat)),
                      net: apart(money(vat.net)),
                    })}
                  </p>
                )}
                {needsInvoice(draft, context) && (
                  <p>{t('expenses.form.fullInvoice', { company: asWritten(company) })}</p>
                )}
              </div>
              <DateField
                id={`${id}-spentOn`}
                label={t('expenses.form.spentOn')}
                value={draft.spentOn}
                error={errorOf('spentOn')}
                min={earliestExpenseDay(country, today)}
                max={today}
                onChange={(spentOn) => change({ spentOn })}
              />
              <TextField
                id={`${id}-supplier`}
                label={t('expenses.form.supplier')}
                value={draft.supplier}
                error={errorOf('supplier')}
                maxLength={maxSupplierLength}
                onChange={(supplier) => change({ supplier })}
              />
              <SelectField<string>
                id={`${id}-payer`}
                label={t('expenses.list.paidBy')}
                hint={t('expenses.form.payerHint')}
                value={draft.payer}
                error={errorOf('payer')}
                placeholder={t('company.choose')}
                options={[
                  { value: byCompany, label: t('expenses.company') },
                  ...people.map((person) => ({
                    value: person.id,
                    label:
                      person.id === rules.me
                        ? t('expenses.form.you', { name: asWritten(person.name) })
                        : person.name,
                  })),
                ]}
                onChange={(payer) => change({ payer })}
                wide
              />
              <TextField
                id={`${id}-description`}
                label={t('expenses.form.description')}
                hint={t('expenses.form.descriptionHint')}
                value={draft.description}
                error={errorOf('description')}
                maxLength={roomToPaste}
                lines={3}
                wide
                onChange={(description) => change({ description })}
              />
            </div>
          </section>
        </div>

        {/* What saving means depends on who paid, and an approved one can't be changed any more. */}
        <p className="field-hint">
          {isApprovedAtOnce ? t('expenses.form.approvedAtOnce') : t('expenses.form.waits')}
        </p>
        <div className="company-save">
          <button type="submit" className="button-primary" disabled={isBusy} aria-busy={isBusy}>
            {isBusy ? t('projects.form.saving') : action}
          </button>
          <Link {...back} className="button-secondary">
            {t('projects.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}

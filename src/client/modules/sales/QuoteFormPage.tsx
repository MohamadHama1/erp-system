// Writing and changing a quote (SPEC-sales §3, §4, §16, T42), at /c/<workspace>/quotes/new and
// …/quotes/<id>/edit: one form.
// - A draft can be saved half finished. The form says what's still missing before it can be sent.
// - The totals follow what's typed, worked out by the server's own code (INP-4). The server works
//   them out again and never reads them from here.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { InvoiceLanguage } from '../../../shared/jurisdiction/types.ts';
import { maxLines } from '../../../shared/sales/lines.ts';
import {
  documentLanguages,
  lastValidUntil,
  maxDocumentText,
  maxReference,
  type Quote,
  type QuoteSave,
  type SalesBasis,
} from '../../../shared/sales/quote.ts';
import { DateField, SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { Blocked, NotLoaded, useLoaded, type Loaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { fieldLabel } from '../company/labels.ts';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { useSession } from '../identity/session.tsx';
import { lineFieldId, lineFieldOrder, LinesEditor } from './LinesEditor.tsx';
import { backToQuotes, quoteHref, type QuoteState } from './paths.ts';
import {
  checkQuote,
  contextOf,
  draftOf,
  emptyQuote,
  lineField,
  previewOf,
  sameDraft,
  type QuoteDraft,
  type QuoteErrors,
} from './quote-draft.ts';
import { Totals } from './Totals.tsx';

type Problem = 'failed' | 'conflict' | 'sent' | 'rates' | 'tooManyLines';

/** The fields around the lines, in the order the first mistake is looked for. */
const fieldsBefore = ['customerId', 'validUntil', 'reference', 'language'] as const;
type Field = (typeof fieldsBefore)[number] | 'text';

/** A longer text can be pasted and is then said to be too long, rather than cut without a word. */
const roomToPaste = 10;

const apiBaseOf = (workspace: string) => `/api/c/${encodeURIComponent(workspace)}`;

export default function QuoteFormPage() {
  const { workspace = '', id } = useParams();
  return id === undefined ? (
    <NewQuote workspace={workspace} />
  ) : (
    <ExistingQuote key={id} workspace={workspace} id={id} />
  );
}

function BackToQuotes({ workspace }: { workspace: string }) {
  const { t } = useTranslation();
  return (
    <Link {...backToQuotes(workspace, undefined)} className="text-link">
      {t('quotes.back')}
    </Link>
  );
}

function NewQuote({ workspace }: { workspace: string }) {
  const basis = useLoaded<SalesBasis>(`${apiBaseOf(workspace)}/quotes/basis`);
  if (basis.data === undefined) {
    return <NotLoaded {...basis} back={<BackToQuotes workspace={workspace} />} of="quotes" />;
  }
  return <QuoteForm workspace={workspace} loaded={basis} basis={basis.data} />;
}

function ExistingQuote({ workspace, id }: { workspace: string; id: string }) {
  const { t } = useTranslation();
  const basis = useLoaded<SalesBasis>(`${apiBaseOf(workspace)}/quotes/basis`);
  const quote = useLoaded<Quote>(`${apiBaseOf(workspace)}/quotes/${encodeURIComponent(id)}`);
  if (quote.data === undefined || quote.load !== 'ready' || basis.data === undefined) {
    // The quote's own answer says most: whether it's there at all.
    const waiting = quote.data === undefined || quote.load !== 'ready' ? quote : basis;
    return <NotLoaded {...waiting} back={<BackToQuotes workspace={workspace} />} of="quotes" />;
  }
  if (quote.data.status !== 'draft') {
    return (
      <Blocked title={t('quotes.form.editTitle')} text={t('quotes.form.isSent')}>
        <Link to={quoteHref(workspace, id)} className="button-secondary">
          {t('quotes.form.openQuote')}
        </Link>
      </Blocked>
    );
  }
  return (
    <QuoteForm
      workspace={workspace}
      loaded={quote}
      basis={basis.data}
      existing={{ quote: quote.data, set: quote.set }}
    />
  );
}

interface QuoteFormProps {
  workspace: string;
  loaded: Pick<Loaded<unknown>, 'gone' | 'sessionEnded'>;
  basis: SalesBasis;
  /** Left out for a new quote. */
  existing?: { quote: Quote; set: (quote: Quote) => void };
}

function QuoteForm({ workspace, loaded, basis, existing }: QuoteFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { list } = (location.state ?? {}) as QuoteState;
  const id = useId();
  const apiBase = apiBaseOf(workspace);
  const quote = existing?.quote;
  const path = `${apiBase}/quotes${quote === undefined ? '' : `/${encodeURIComponent(quote.id)}`}`;
  const { country } = session.workspace;
  const context = useMemo(() => contextOf(basis, country, language), [basis, country, language]);

  const [original, setOriginal] = useState(() => ({
    draft: quote === undefined ? emptyQuote(context) : draftOf(quote, language),
    updatedAt: quote?.updatedAt ?? '',
  }));
  const [draft, setDraft] = useState(original.draft);
  const [errors, setErrors] = useState<QuoteErrors>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once a save has gone through, so leaving for the quote's page doesn't ask.
  const saved = useRef(false);

  const heading = quote === undefined ? t('quotes.form.newTitle') : t('quotes.form.editTitle');
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () => !saved.current && !sameDraft(draft, original.draft),
    [draft, original],
  );
  const preview = useMemo(() => previewOf(draft, context), [draft, context]);

  const kept: QuoteState = list === undefined ? {} : { list };
  const back =
    quote === undefined
      ? backToQuotes(workspace, list)
      : { to: quoteHref(workspace, quote.id), state: kept };

  /** Changes the draft. What was wrong with that field is no longer said. */
  function edit(change: Partial<QuoteDraft>, field: string): void {
    setDraft((current) => ({ ...current, ...change }));
    setNowCurrent(false);
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([wrong]) => wrong !== field)),
    );
  }

  function showErrors(wrong: QuoteErrors): void {
    setErrors(wrong);
    const first =
      fieldsBefore.find((field) => wrong[field] !== undefined) ??
      draft.lines
        .flatMap(({ key }) => lineFieldOrder.map((field) => ({ key, field })))
        .find(({ key, field }) => wrong[lineField(key, field)] !== undefined) ??
      (wrong['text'] === undefined ? undefined : 'text');
    if (first === undefined) setProblem(wrong['lines'] === 'too_big' ? 'tooManyLines' : 'failed');
    else {
      const element =
        typeof first === 'string' ? `${id}-${first}` : lineFieldId(id, first.key, first.field);
      document.getElementById(element)?.focus();
    }
  }

  function refused(error: unknown): void {
    if (!(error instanceof ApiError)) setProblem('failed');
    else if (error.status === 401) loaded.sessionEnded();
    else if (error.status === 404 && existing !== undefined) loaded.gone();
    else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
    else if (error.code === 'ALREADY_ISSUED') setProblem('sent');
    else if (error.status === 422) {
      const codes = fieldCodesFromServer(error.fields);
      // The only thing about the lines that this form can't have checked: the country's rates.
      if (codes['lines'] === 'cannot_be_chosen') setProblem('rates');
      else showErrors(codes);
    } else setProblem('failed');
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setProblem(undefined);
    setNowCurrent(false);
    const checked = checkQuote(draft, context);
    if (!checked.ok) return showErrors(checked.errors);
    setErrors({});
    setBusy(true);
    try {
      const { id: savedId } =
        quote === undefined
          ? await api.post<Quote>(path, checked.body)
          : await api.put<Quote>(path, {
              ...checked.body,
              updatedAt: original.updatedAt,
            } satisfies QuoteSave);
      saved.current = true;
      void navigate(quoteHref(workspace, savedId), {
        replace: true,
        state: { ...kept, done: quote === undefined ? 'added' : 'saved' } satisfies QuoteState,
      });
    } catch (error) {
      refused(error);
    } finally {
      setBusy(false);
    }
  }

  async function takeCurrent(): Promise<void> {
    setBusy(true);
    try {
      const current = await api.get<Quote>(path);
      const taken = { draft: draftOf(current, language), updatedAt: current.updatedAt };
      setOriginal(taken);
      setDraft(taken.draft);
      setErrors({});
      setProblem(undefined);
      setNowCurrent(current.status === 'draft');
      existing?.set(current);
    } catch (error) {
      refused(error);
    } finally {
      setBusy(false);
    }
  }

  const number = new Intl.NumberFormat(language);
  function errorOf(field: Field): string | undefined {
    const code = errors[field];
    if (code === undefined) return undefined;
    if (field === 'customerId') {
      return code === 'typed'
        ? t('quotes.form.errors.customerTyped')
        : t('quotes.form.errors.customer');
    }
    if (field === 'validUntil') return t('quotes.form.errors.validUntil');
    if (code === 'too_big' && (field === 'reference' || field === 'text')) {
      const max = field === 'reference' ? maxReference : maxDocumentText;
      return t('quotes.form.errors.tooLong', { max: number.format(max) });
    }
    return t('quotes.form.errors.invalid');
  }

  const missing = [
    ...preview.gaps.map((gap) => t(`sales.gaps.${gap}`)),
    ...(basis.missing.length === 0
      ? []
      : [
          t('quotes.form.missingCompany', {
            fields: new Intl.ListFormat(language).format(
              basis.missing.map((field) => fieldLabel(t, country, field)),
            ),
          }),
        ]),
  ];

  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">{heading}</h2>
        {quote === undefined && <p className="members-intro">{t('quotes.form.newIntro')}</p>}
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>
            {problem === 'conflict' && t('quotes.form.conflict')}
            {problem === 'sent' && t('quotes.form.isSent')}
            {problem === 'rates' && t('sales.lines.errors.rates')}
            {problem === 'tooManyLines' &&
              t('quotes.form.errors.tooManyLines', { max: number.format(maxLines) })}
            {problem === 'failed' && t('quotes.form.failed')}
          </p>
          {problem === 'conflict' && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => void takeCurrent()}
            >
              {t('quotes.form.showCurrent')}
            </button>
          )}
          {problem === 'sent' && (
            <Link {...back} className="button-secondary">
              {t('quotes.form.openQuote')}
            </Link>
          )}
        </div>
      )}
      {nowCurrent && (
        <p className="form-notice" role="status">
          {t('quotes.form.nowCurrent')}
        </p>
      )}

      <form className="customer-form-parts" noValidate onSubmit={(event) => void save(event)}>
        <section className="card members-card" aria-labelledby={`${id}-about`}>
          <h3 id={`${id}-about`} className="members-card-title">
            {t('quotes.form.about')}
          </h3>
          <div className="company-fields">
            <CustomerPicker
              id={`${id}-customerId`}
              apiBase={apiBase}
              label={t('quotes.form.customer')}
              error={errorOf('customerId')}
              customer={draft.customer}
              typed={draft.typedCustomer}
              onChange={({ customer, typed }) =>
                edit({ customer, typedCustomer: typed }, 'customerId')
              }
            />
            <DateField
              id={`${id}-validUntil`}
              label={t('quotes.form.validUntil')}
              value={draft.validUntil}
              error={errorOf('validUntil')}
              min={basis.today}
              max={lastValidUntil}
              onChange={(validUntil) => edit({ validUntil }, 'validUntil')}
            />
            <TextField
              id={`${id}-reference`}
              label={t('quotes.form.reference')}
              hint={t('quotes.form.referenceHint')}
              value={draft.reference}
              error={errorOf('reference')}
              maxLength={maxReference * roomToPaste}
              onChange={(reference) => edit({ reference }, 'reference')}
            />
            <SelectField<InvoiceLanguage>
              id={`${id}-language`}
              label={t('quotes.form.language')}
              hint={t('quotes.form.languageHint')}
              value={draft.language}
              error={errorOf('language')}
              options={documentLanguages.map((value) => ({
                value,
                label: t(`platform.languages.${value}`),
              }))}
              onChange={(chosen) =>
                edit({ language: chosen === '' ? draft.language : chosen }, 'language')
              }
            />
          </div>
        </section>

        <LinesEditor
          id={id}
          lines={draft.lines}
          context={context}
          errors={errors}
          nets={preview.nets}
          onChange={(lines, changed) => edit({ lines }, changed ?? 'lines')}
        >
          <Totals totals={preview.totals} vat={context.vat} />
        </LinesEditor>

        <div className="card members-card">
          <div className="company-fields leave-fields">
            <TextField
              id={`${id}-text`}
              label={t('quotes.form.text')}
              hint={t('quotes.form.textHint')}
              value={draft.text}
              error={errorOf('text')}
              maxLength={maxDocumentText * roomToPaste}
              lines={4}
              wide
              onChange={(text) => edit({ text }, 'text')}
            />
          </div>
        </div>

        <section className="sale-missing" aria-labelledby={`${id}-missing`}>
          {missing.length === 0 ? (
            <p id={`${id}-missing`}>{t('quotes.form.ready')}</p>
          ) : (
            <>
              <h3 id={`${id}-missing`} className="sale-missing-title">
                {t('quotes.form.missingTitle')}
              </h3>
              <ul>
                {missing.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        <div className="company-save">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
            {busy ? t('quotes.form.saving') : t('quotes.form.save')}
          </button>
          <Link {...back} className="button-secondary">
            {t('quotes.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}

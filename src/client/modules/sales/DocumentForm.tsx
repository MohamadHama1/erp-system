// Writing and changing a quote or an invoice (SPEC-sales §3 to §5, §16, T42, T43): one form for both.
// QuoteFormPage and InvoiceFormPage add the fields their kind has of its own.
// - A draft can be saved half finished. The form says what's still missing before it can go out, and
//   which characters its PDF can't show, while someone types (T44).
// - The totals follow what's typed, worked out by the server's own code (INP-4). The server works
//   them out again and never reads them from here.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { MissingField } from '../../../shared/company/ready.ts';
import type { InvoiceLanguage } from '../../../shared/jurisdiction/types.ts';
import {
  documentLanguages,
  maxDocumentText,
  maxReference,
  type SalesBasis,
} from '../../../shared/sales/document.ts';
import { maxLines } from '../../../shared/sales/lines.ts';
import { unprintableIn } from '../../../shared/sales/printable.ts';
import { SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { Blocked, NotLoaded, useLoaded, type Loaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { fieldLabel } from '../company/labels.ts';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { useSession } from '../identity/session.tsx';
import {
  contextOf,
  lineField,
  sameDraft,
  type Checked,
  type DocumentContext,
  type DocumentDraft,
  type DocumentInput,
  type DraftErrors,
  type LinesPreview,
} from './document-draft.ts';
import { gapText, unprintableHere, type DocumentGap } from './gaps.ts';
import { lineFieldId, lineFieldOrder, LinesEditor } from './LinesEditor.tsx';
import { backToList, documentHref, type DocumentKind, type DocumentState } from './paths.ts';
import { Totals } from './Totals.tsx';

type Problem = 'failed' | 'conflict' | 'locked' | 'rates' | 'tooManyLines';

/** A longer text can be pasted and is then said to be too long, rather than cut without a word. */
const roomToPaste = 10;

const apiBaseOf = (workspace: string) => `/api/c/${encodeURIComponent(workspace)}`;

/** What a saved draft of either kind has. */
interface SavedDocument {
  id: string;
  status: string;
  updatedAt: string;
}

/** What the fields of one kind get to work with. */
export interface OwnFieldsProps<Draft> {
  id: (field: string) => string;
  draft: Draft;
  /** The code of what's wrong with a field. */
  errors: DraftErrors;
  /** The change, and the fields it's about: what was wrong with them is no longer said. */
  edit: (change: Partial<Draft>, ...fields: string[]) => void;
  basis: SalesBasis;
}

/** What one kind of document adds to the form. */
export interface DocumentFormKind<Draft extends DocumentDraft, Saved extends SavedDocument> {
  of: DocumentKind;
  /** Its own fields, in the order the first mistake is looked for. */
  fields: readonly (keyof Draft & string)[];
  Fields: (props: OwnFieldsProps<Draft>) => ReactNode;
  empty: (context: DocumentContext, basis: SalesBasis) => Draft;
  draftOf: (saved: Saved, locale: string) => Draft;
  check: (draft: Draft, context: DocumentContext) => Checked<DocumentInput>;
  preview: (
    draft: Draft,
    context: DocumentContext,
  ) => LinesPreview & { gaps: readonly DocumentGap[]; rateChangesOn?: string | null };
}

interface PageProps<Draft extends DocumentDraft, Saved extends SavedDocument> {
  /** The same object every time it's drawn. */
  kind: DocumentFormKind<Draft, Saved>;
}

export function DocumentFormPage<Draft extends DocumentDraft, Saved extends SavedDocument>({
  kind,
}: PageProps<Draft, Saved>) {
  const { workspace = '', id } = useParams();
  return id === undefined ? (
    <NewDocument kind={kind} workspace={workspace} />
  ) : (
    <ExistingDocument key={id} kind={kind} workspace={workspace} id={id} />
  );
}

function BackToList({ of, workspace }: { of: DocumentKind; workspace: string }) {
  const { t } = useTranslation();
  return (
    <Link {...backToList(of, workspace, undefined)} className="text-link">
      {t(`${of}.back`)}
    </Link>
  );
}

function NewDocument<Draft extends DocumentDraft, Saved extends SavedDocument>({
  kind,
  workspace,
}: PageProps<Draft, Saved> & { workspace: string }) {
  const { of } = kind;
  const basis = useLoaded<SalesBasis>(`${apiBaseOf(workspace)}/quotes/basis`);
  if (basis.data === undefined) {
    return <NotLoaded {...basis} back={<BackToList of={of} workspace={workspace} />} of={of} />;
  }
  return <DocumentForm kind={kind} workspace={workspace} loaded={basis} basis={basis.data} />;
}

function ExistingDocument<Draft extends DocumentDraft, Saved extends SavedDocument>({
  kind,
  workspace,
  id,
}: PageProps<Draft, Saved> & { workspace: string; id: string }) {
  const { t } = useTranslation();
  const { of } = kind;
  const basis = useLoaded<SalesBasis>(`${apiBaseOf(workspace)}/quotes/basis`);
  const saved = useLoaded<Saved>(`${apiBaseOf(workspace)}/${of}/${encodeURIComponent(id)}`);
  if (saved.data === undefined || saved.load !== 'ready' || basis.data === undefined) {
    // The document's own answer says most: whether it's there at all.
    const waiting = saved.data === undefined || saved.load !== 'ready' ? saved : basis;
    return <NotLoaded {...waiting} back={<BackToList of={of} workspace={workspace} />} of={of} />;
  }
  if (saved.data.status !== 'draft') {
    return (
      <Blocked title={t(`${of}.form.editTitle`)} text={t(`${of}.form.isLocked`)}>
        <Link to={documentHref(of, workspace, id)} className="button-secondary">
          {t(`${of}.form.open`)}
        </Link>
      </Blocked>
    );
  }
  return (
    <DocumentForm
      kind={kind}
      workspace={workspace}
      loaded={saved}
      basis={basis.data}
      existing={{ saved: saved.data, set: saved.set }}
    />
  );
}

interface DocumentFormProps<Draft extends DocumentDraft, Saved extends SavedDocument> {
  kind: DocumentFormKind<Draft, Saved>;
  workspace: string;
  loaded: Pick<Loaded<unknown>, 'gone' | 'sessionEnded'>;
  basis: SalesBasis;
  /** Left out for a new one. */
  existing?: { saved: Saved; set: (saved: Saved) => void };
}

function DocumentForm<Draft extends DocumentDraft, Saved extends SavedDocument>({
  kind,
  workspace,
  loaded,
  basis,
  existing,
}: DocumentFormProps<Draft, Saved>) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { list } = (location.state ?? {}) as DocumentState;
  const id = useId();
  const fieldId = useCallback((field: string) => `${id}-${field}`, [id]);
  const apiBase = apiBaseOf(workspace);
  const { of, Fields } = kind;
  const saved = existing?.saved;
  const path = `${apiBase}/${of}${saved === undefined ? '' : `/${encodeURIComponent(saved.id)}`}`;
  const { country } = session.workspace;
  const context = useMemo(() => contextOf(basis, country, language), [basis, country, language]);
  const missingCompany: readonly MissingField[] = basis.missing[of];

  const [original, setOriginal] = useState(() => ({
    draft: saved === undefined ? kind.empty(context, basis) : kind.draftOf(saved, language),
    updatedAt: saved?.updatedAt ?? '',
  }));
  const [draft, setDraft] = useState(original.draft);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once a save has gone through, so leaving for the document's page doesn't ask.
  const isSaved = useRef(false);

  const heading = saved === undefined ? t(`${of}.form.newTitle`) : t(`${of}.form.editTitle`);
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () => !isSaved.current && !sameDraft(draft, original.draft),
    [draft, original],
  );
  const preview = useMemo(() => kind.preview(draft, context), [kind, draft, context]);

  const kept: DocumentState = list === undefined ? {} : { list };
  const back =
    saved === undefined
      ? backToList(of, workspace, list)
      : { to: documentHref(of, workspace, saved.id), state: kept };

  function edit(change: Partial<Draft> | Partial<DocumentDraft>, ...fields: string[]): void {
    setDraft((current) => ({ ...current, ...change }));
    setNowCurrent(false);
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([wrong]) => !fields.includes(wrong))),
    );
  }

  function showErrors(wrong: DraftErrors): void {
    setErrors(wrong);
    const first =
      ['customerId', ...kind.fields, 'reference', 'language'].find(
        (field) => wrong[field] !== undefined,
      ) ??
      draft.lines
        .flatMap(({ key }) => lineFieldOrder.map((field) => ({ key, field })))
        .find(({ key, field }) => wrong[lineField(key, field)] !== undefined) ??
      (wrong['text'] === undefined ? undefined : 'text');
    if (first === undefined) setProblem(wrong['lines'] === 'too_big' ? 'tooManyLines' : 'failed');
    else {
      const element =
        typeof first === 'string' ? fieldId(first) : lineFieldId(id, first.key, first.field);
      document.getElementById(element)?.focus();
    }
  }

  function refused(error: unknown): void {
    if (!(error instanceof ApiError)) setProblem('failed');
    else if (error.status === 401) loaded.sessionEnded();
    else if (error.status === 404 && existing !== undefined) loaded.gone();
    else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
    else if (error.code === 'ALREADY_ISSUED') setProblem('locked');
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
    const checked = kind.check(draft, context);
    if (!checked.ok) return showErrors(checked.errors);
    setErrors({});
    setBusy(true);
    try {
      const { id: savedId } =
        saved === undefined
          ? await api.post<Saved>(path, checked.body)
          : await api.put<Saved>(path, { ...checked.body, updatedAt: original.updatedAt });
      isSaved.current = true;
      void navigate(documentHref(of, workspace, savedId), {
        replace: true,
        state: { ...kept, done: saved === undefined ? 'added' : 'saved' } satisfies DocumentState,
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
      const current = await api.get<Saved>(path);
      const taken = { draft: kind.draftOf(current, language), updatedAt: current.updatedAt };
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
  function errorOf(field: 'customerId' | 'reference' | 'language' | 'text'): string | undefined {
    const code = errors[field];
    if (code === undefined) {
      return field === 'reference' || field === 'text'
        ? unprintableHere(t, draft[field])
        : undefined;
    }
    if (field === 'customerId') {
      return code === 'typed'
        ? t('sales.form.errors.customerTyped')
        : t('sales.form.errors.customer');
    }
    if (code === 'too_big' && (field === 'reference' || field === 'text')) {
      const max = field === 'reference' ? maxReference : maxDocumentText;
      return t('sales.form.errors.tooLong', { max: number.format(max) });
    }
    return t('sales.form.errors.invalid');
  }

  const typed = [
    draft.reference,
    draft.text,
    ...draft.lines.map((line) => line.description),
    // The others don't show their reason, and it isn't saved.
    ...draft.lines.filter((line) => line.vatRate === 'exempt').map((line) => line.exemptReason),
  ];
  const missing = [
    ...(typed.some((text) => unprintableIn(text) !== '') ? [t('sales.form.unprintable')] : []),
    ...preview.gaps.map((gap) => gapText(t, gap, language, preview.rateChangesOn)),
    ...(missingCompany.length === 0
      ? []
      : [
          t('sales.form.missingCompany', {
            fields: new Intl.ListFormat(language).format(
              missingCompany.map((field) => fieldLabel(t, country, field)),
            ),
          }),
        ]),
  ];

  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">{heading}</h2>
        {saved === undefined && <p className="members-intro">{t(`${of}.form.newIntro`)}</p>}
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>
            {problem === 'conflict' && t(`${of}.form.conflict`)}
            {problem === 'locked' && t(`${of}.form.isLocked`)}
            {problem === 'rates' && t('sales.lines.errors.rates')}
            {problem === 'tooManyLines' &&
              t(`${of}.form.errors.tooManyLines`, { max: number.format(maxLines) })}
            {problem === 'failed' && t('sales.form.failed')}
          </p>
          {problem === 'conflict' && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => void takeCurrent()}
            >
              {t('sales.form.showCurrent')}
            </button>
          )}
          {problem === 'locked' && (
            <Link {...back} className="button-secondary">
              {t(`${of}.form.open`)}
            </Link>
          )}
        </div>
      )}
      {nowCurrent && (
        <p className="form-notice" role="status">
          {t('sales.form.nowCurrent')}
        </p>
      )}

      <form className="customer-form-parts" noValidate onSubmit={(event) => void save(event)}>
        <section className="card members-card" aria-labelledby={`${id}-about`}>
          <h3 id={`${id}-about`} className="members-card-title">
            {t(`${of}.form.about`)}
          </h3>
          <div className="company-fields">
            <CustomerPicker
              id={fieldId('customerId')}
              apiBase={apiBase}
              label={t('sales.form.customer')}
              error={errorOf('customerId')}
              customer={draft.customer}
              typed={draft.typedCustomer}
              onChange={({ customer, typed }) =>
                edit({ customer, typedCustomer: typed }, 'customerId')
              }
            />
            <Fields id={fieldId} draft={draft} errors={errors} edit={edit} basis={basis} />
            <TextField
              id={fieldId('reference')}
              label={t('sales.form.reference')}
              hint={t('sales.form.referenceHint')}
              value={draft.reference}
              error={errorOf('reference')}
              maxLength={maxReference * roomToPaste}
              onChange={(reference) => edit({ reference }, 'reference')}
            />
            <SelectField<InvoiceLanguage>
              id={fieldId('language')}
              label={t('sales.form.language')}
              hint={t('sales.form.languageHint')}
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
          vat={preview.vat}
          errors={errors}
          nets={preview.nets}
          onChange={(lines, changed) => edit({ lines }, changed ?? 'lines')}
        >
          <Totals totals={preview.totals} vat={preview.vat} />
        </LinesEditor>

        <div className="card members-card">
          <div className="company-fields leave-fields">
            <TextField
              id={fieldId('text')}
              label={t('sales.form.text')}
              hint={t('sales.form.textHint')}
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
            <p id={`${id}-missing`}>{t(`${of}.form.ready`)}</p>
          ) : (
            <>
              <h3 id={`${id}-missing`} className="sale-missing-title">
                {t(`${of}.form.missingTitle`)}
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
            {busy ? t('sales.form.saving') : t('sales.form.save')}
          </button>
          <Link {...back} className="button-secondary">
            {t('sales.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}

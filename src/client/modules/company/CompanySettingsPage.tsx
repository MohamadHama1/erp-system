// The Owner's company page (SPEC-company §10, T27), at /c/<workspace>/settings/company: what quotes
// and invoices say about the company. Five parts: Company (with the logo), Taxes, Bank details,
// Numbers and Country, with "Before you send an invoice" on top while the law's fields are missing.
// - Each part checks its fields with the server's own schema before sending, and shows the
//   server's 422 the same way, under the field.
// - Bank details and the country need a code confirmed in the last 5 minutes (ADM-2): when the
//   server answers REAUTH_REQUIRED, the part asks for a code, then repeats what was asked.
// - Local terms (Organisationsnummer, F-skatt, Steuernummer, USt-IdNr.) stay as the country writes
//   them, in every language, with a plain explanation in the page's language.
// - Last come the company's data and its deletion, from `privacy` (SPEC-privacy §5, §7, T28).
import { ImageUp, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import {
  bankFields,
  isGmbh,
  legalForms,
  type BankField,
  type LegalForm,
} from '../../../shared/company/profile.ts';
import type { MissingField } from '../../../shared/company/ready.ts';
import type { CompanyView, LogoSaved } from '../../../shared/company/view.ts';
import type { TwoFactorCodeBody } from '../../../shared/identity/session.ts';
import { germanStateNames } from '../../../shared/jurisdiction/states.ts';
import type { CountryCode, GermanState } from '../../../shared/jurisdiction/types.ts';
import { CheckField, SelectField, TextField } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { CodeForm, type CodeProblem } from '../identity/CodeForm.tsx';
import { minutesAndSeconds, useCountdown } from '../identity/countdown.ts';
import { loginHref } from '../identity/paths.ts';
import { useSession, type LoginState } from '../identity/session.tsx';
import { CompanyDataSections } from '../privacy/CompanyDataSections.tsx';
import {
  bankBodyOf,
  bankDraftOf,
  checkBank,
  checkDetails,
  detailsBodyOf,
  detailsDraftOf,
  type BankDraft,
  type DetailsDraft,
} from './draft.ts';
import { MunicipalDays } from './MunicipalDays.tsx';

type Load = 'loading' | 'ready' | 'forbidden' | 'failed';
/** The parts with a Save button of their own. */
type Part = 'company' | 'taxes' | 'numbers' | 'bank';
type Busy = 'details' | 'bank' | 'country' | 'logo';
/** What waits for a code before it's sent again. */
type Pending = { kind: 'bank' } | { kind: 'country'; country: CountryCode };
type Problem = 'failed' | 'numberingLocked' | 'countryLocked' | 'throttled';
type LogoProblem = 'type' | 'size' | 'dimensions' | 'structure' | 'failed';

const maxLogoBytes = 1024 * 1024;
const logoTypes = new Set(['image/png', 'image/jpeg']);

/** The details fields in the page's order, for focusing the first one that's wrong. */
const detailsOrder = [
  'name',
  'street',
  'street2',
  'postalCode',
  'city',
  'paymentTermsDays',
  'privacyContact',
  'state',
  'legalForm',
  'taxNumber',
  'vatNumber',
  'seat',
  'registerCourt',
  'registerNumber',
  'directors',
  'supervisoryChair',
  'quoteNumbering',
  'invoiceNumbering',
] as const;

/** Where "Before you send an invoice" takes each missing item. */
const fieldOfMissing: Record<MissingField, string> = {
  name: 'name',
  street: 'street',
  postalCode: 'postalCode',
  city: 'city',
  taxNumber: 'taxNumber',
  vatNumber: 'vatNumber',
  taxIds: 'taxNumber',
  state: 'state',
  legalForm: 'legalForm',
  seat: 'seat',
  registerCourt: 'registerCourt',
  registerNumber: 'registerNumber',
  directors: 'directors',
  bankAccount: 'bankgiro',
  iban: 'iban',
};

/** The local terms, written as each country writes them, in every language. */
const swedishTerms = [
  'taxNumber',
  'vatNumber',
  'smallBusinessExempt',
  'fSkatt',
  'bankgiro',
  'plusgiro',
] as const;
const germanTerms = [
  'taxNumber',
  'vatNumber',
  'smallBusinessExempt',
  'state',
  'legalForm',
  'seat',
  'registerCourt',
  'registerNumber',
  'directors',
  'supervisoryChair',
] as const;
type SwedishTerm = (typeof swedishTerms)[number];
type GermanTerm = (typeof germanTerms)[number];
const isSwedishTerm = (field: string): field is SwedishTerm =>
  (swedishTerms as readonly string[]).includes(field);
const isGermanTerm = (field: string): field is GermanTerm =>
  (germanTerms as readonly string[]).includes(field);

/** The fields with the same name everywhere, translated. */
const plainFields = [
  'name',
  'street',
  'street2',
  'postalCode',
  'city',
  'paymentTermsDays',
  'privacyContact',
  'iban',
  'bic',
  'quoteNumbering',
  'invoiceNumbering',
] as const;
type PlainField = (typeof plainFields)[number];
const isPlainField = (field: string): field is PlainField =>
  (plainFields as readonly string[]).includes(field);

const numberingProblems = ['length', 'characters', 'counter', 'year'] as const;
const isNumberingProblem = (code: string): code is (typeof numberingProblems)[number] =>
  (numberingProblems as readonly string[]).includes(code);

export default function CompanySettingsPage() {
  const { t } = useTranslation();
  const { session, recheck } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const company = session.workspace.name;
  const { secondsLeft, start: wait } = useCountdown();

  const [load, setLoad] = useState<Load>('loading');
  const [view, setView] = useState<CompanyView | undefined>();
  const [details, setDetails] = useState<DetailsDraft | undefined>();
  const [bank, setBank] = useState<BankDraft | undefined>();
  const [errors, setErrors] = useState<FieldCodes>({});
  const [bankErrors, setBankErrors] = useState<FieldCodes>({});
  const [busy, setBusy] = useState<Busy | undefined>();
  const [saved, setSaved] = useState<Part | undefined>();
  const [problem, setProblem] = useState<Problem | undefined>();
  const [pending, setPending] = useState<Pending | undefined>();
  const [moving, setMoving] = useState(false);
  const [moved, setMoved] = useState(false);
  const [logoProblem, setLogoProblem] = useState<LogoProblem | undefined>();
  const [logoWait, setLogoWait] = useState<number | undefined>();
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  // The upload button is disabled while a logo is sent, so focus returns to it after that render.
  const [focusUpload, setFocusUpload] = useState(0);
  const alertBox = useRef<HTMLParagraphElement>(null);
  const [focusAlert, setFocusAlert] = useState(0);

  const title = t('company.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const sessionEnded = useCallback(() => {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }, [navigate, workspace]);

  /** Shows a view from the server; the forms named start again from what it holds. */
  const apply = useCallback(
    (next: CompanyView, reset: { details?: boolean; bank?: boolean } = {}) => {
      setView(next);
      if (reset.details === true) setDetails(detailsDraftOf(next.profile));
      if (reset.bank === true) setBank(bankDraftOf(next.profile));
    },
    [],
  );

  const refresh = useCallback(async () => {
    try {
      const next = await api.get<CompanyView>(`${apiBase}/company`);
      apply(next, { details: true, bank: true });
      setLoad('ready');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) sessionEnded();
      else if (error instanceof ApiError && error.status === 403) setLoad('forbidden');
      else setLoad((current) => (current === 'ready' ? current : 'failed'));
    }
  }, [apiBase, apply, sessionEnded]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (focusAlert > 0) alertBox.current?.focus();
  }, [focusAlert]);

  useEffect(() => {
    if (focusUpload > 0) uploadButton.current?.focus();
  }, [focusUpload]);

  const fieldId = (field: string) => `${id}-${field}`;
  const focusField = (field: string) => document.getElementById(fieldId(field))?.focus();

  /** Shows a problem at the top and moves there, so it's read. */
  function showProblem(next: Problem) {
    setProblem(next);
    setFocusAlert((count) => count + 1);
  }

  /** Whatever the server said, as the page should take it. True when it was handled here. */
  function handled(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    if (error.status === 401) {
      sessionEnded();
      return true;
    }
    if (error.status === 403 && error.code !== 'REAUTH_REQUIRED') {
      setLoad('forbidden');
      return true;
    }
    return false;
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>, part: Part) {
    event.preventDefault();
    if (view === undefined || details === undefined || busy !== undefined) return;
    setSaved(undefined);
    setProblem(undefined);
    const codes = checkDetails(view.country, details);
    if (codes !== undefined) {
      setErrors(codes);
      const first = detailsOrder.find((field) => codes[field] !== undefined);
      if (first !== undefined) focusField(first);
      return;
    }
    setErrors({});
    setBusy('details');
    try {
      const next = await api.put<CompanyView>(
        `${apiBase}/company`,
        detailsBodyOf(view.country, details),
      );
      apply(next, { details: true });
      setSaved(part);
      if (next.profile.name !== company) recheck();
    } catch (error) {
      if (handled(error)) return;
      if (error instanceof ApiError && error.status === 422) {
        const fromServer = fieldCodesFromServer(error.fields);
        setErrors(fromServer);
        const first = detailsOrder.find((field) => fromServer[field] !== undefined);
        if (first !== undefined) focusField(first);
        else showProblem('failed');
      } else if (error instanceof ApiError && error.code === 'NUMBERING_LOCKED') {
        showProblem('numberingLocked');
        void refresh();
      } else {
        showProblem('failed');
      }
    } finally {
      setBusy(undefined);
    }
  }

  async function sendBank(): Promise<void> {
    if (view === undefined || bank === undefined) return;
    setBusy('bank');
    try {
      const next = await api.put<CompanyView>(
        `${apiBase}/company/bank`,
        bankBodyOf(view.country, bank),
      );
      setPending(undefined);
      apply(next, { bank: true });
      setSaved('bank');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REAUTH_REQUIRED') {
        setPending({ kind: 'bank' });
      } else if (handled(error)) {
        return;
      } else if (error instanceof ApiError && error.status === 422) {
        setPending(undefined);
        const fromServer = fieldCodesFromServer(error.fields);
        setBankErrors(fromServer);
        const first = bankFields.find((field) => fromServer[field] !== undefined);
        if (first !== undefined) focusField(first);
      } else {
        setPending(undefined);
        showProblem('failed');
      }
    } finally {
      setBusy(undefined);
    }
  }

  function saveBank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (view === undefined || bank === undefined || busy !== undefined) return;
    setSaved(undefined);
    setProblem(undefined);
    const codes = checkBank(view.country, bank);
    if (codes !== undefined) {
      setBankErrors(codes);
      const first = bankFields.find((field) => codes[field] !== undefined);
      if (first !== undefined) focusField(first);
      return;
    }
    setBankErrors({});
    void sendBank();
  }

  async function moveTo(country: CountryCode): Promise<void> {
    setBusy('country');
    setProblem(undefined);
    try {
      const next = await api.put<CompanyView>(`${apiBase}/company/country`, { country });
      setPending(undefined);
      setMoving(false);
      setErrors({});
      setBankErrors({});
      apply(next, { details: true, bank: true });
      setMoved(true);
      recheck();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REAUTH_REQUIRED') {
        setPending({ kind: 'country', country });
      } else if (handled(error)) {
        return;
      } else if (error instanceof ApiError && error.code === 'COUNTRY_LOCKED') {
        setPending(undefined);
        setMoving(false);
        showProblem('countryLocked');
        void refresh();
      } else {
        setPending(undefined);
        showProblem('failed');
      }
    } finally {
      setBusy(undefined);
    }
  }

  async function reauthenticate(body: TwoFactorCodeBody): Promise<CodeProblem | undefined> {
    setProblem(undefined);
    try {
      await api.post(`${apiBase}/reauth`, body);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 422) return error.code === 'INVALID_CODE' ? 'wrong' : 'format';
        if (error.status === 429) {
          wait(error.retryAfterSeconds ?? 60);
          showProblem('throttled');
          return undefined;
        }
        if (error.status === 401) {
          sessionEnded();
          return undefined;
        }
      }
      showProblem('failed');
      return undefined;
    }
    if (pending?.kind === 'bank') await sendBank();
    else if (pending?.kind === 'country') await moveTo(pending.country);
    return undefined;
  }

  async function uploadLogo(file: File): Promise<void> {
    setLogoProblem(undefined);
    setLogoWait(undefined);
    // Checked here first, to say so at once; the server checks the bytes themselves.
    if (!logoTypes.has(file.type)) return setLogoProblem('type');
    if (file.size > maxLogoBytes) return setLogoProblem('size');
    setBusy('logo');
    try {
      const { logo } = await api.putFile<LogoSaved>(`${apiBase}/company/logo`, file);
      setView((current) => (current === undefined ? current : { ...current, logo }));
    } catch (error) {
      if (handled(error)) return;
      if (error instanceof ApiError && error.status === 422) {
        const code = error.fields.body;
        setLogoProblem(
          code === 'type' || code === 'size' || code === 'dimensions' || code === 'structure'
            ? code
            : 'failed',
        );
      } else if (error instanceof ApiError && error.status === 413) {
        setLogoProblem('size');
      } else if (error instanceof ApiError && error.status === 415) {
        setLogoProblem('type');
      } else if (error instanceof ApiError && error.status === 429) {
        setLogoWait(error.retryAfterSeconds ?? 60);
      } else {
        setLogoProblem('failed');
      }
    } finally {
      setBusy(undefined);
      setFocusUpload((count) => count + 1);
      if (fileInput.current !== null) fileInput.current.value = '';
    }
  }

  async function removeLogo(): Promise<void> {
    setLogoProblem(undefined);
    setBusy('logo');
    try {
      await api.delete(`${apiBase}/company/logo`);
      setView((current) => (current === undefined ? current : { ...current, logo: null }));
    } catch (error) {
      if (!handled(error)) setLogoProblem('failed');
    } finally {
      setBusy(undefined);
      // The Remove button is gone now; the upload button is next to where it was.
      setFocusUpload((count) => count + 1);
    }
  }

  if (load === 'loading') {
    return (
      <p className="page-loading" role="status">
        {t('company.loading')}
      </p>
    );
  }

  if (load !== 'ready' || view === undefined || details === undefined || bank === undefined) {
    const forbidden = load === 'forbidden';
    return (
      <section className="card members-blocked" aria-labelledby={`${id}-blocked`}>
        <h2 id={`${id}-blocked`} className="members-title">
          {forbidden ? t('company.ownerOnlyTitle') : title}
        </h2>
        <p className="members-intro">
          {forbidden ? t('company.ownerOnlyBody', { company }) : t('company.failed')}
        </p>
        {!forbidden && (
          <div className="button-row">
            <button type="button" className="button-secondary" onClick={() => void refresh()}>
              {t('company.retry')}
            </button>
          </div>
        )}
      </section>
    );
  }

  const { country } = view;
  const countryName = (code: CountryCode) => t(`identity.signup.countries.${code}`);
  const otherCountry: CountryCode = country === 'SE' ? 'DE' : 'SE';
  const gmbh = country === 'DE' && isGmbh(details.legalForm === '' ? null : details.legalForm);

  /** The local term for a field in this company's country, kept as the country writes it. */
  function termOf(field: string): string | undefined {
    if (country === 'SE') return isSwedishTerm(field) ? t(`company.terms.SE.${field}`) : undefined;
    return isGermanTerm(field) ? t(`company.terms.DE.${field}`) : undefined;
  }
  /** What a local term means, in the page's language. */
  function explain(field: string): string | undefined {
    if (country === 'SE')
      return isSwedishTerm(field) ? t(`company.explain.SE.${field}`) : undefined;
    return isGermanTerm(field) ? t(`company.explain.DE.${field}`) : undefined;
  }
  /** A field's label: the local term where there is one, otherwise its name in this language. */
  function labelText(field: string): string {
    const term = termOf(field);
    if (term !== undefined) return term;
    return isPlainField(field) ? t(`company.fields.${field}`) : field;
  }
  const label = (field: string) =>
    termOf(field) === undefined ? labelText(field) : <bdi>{labelText(field)}</bdi>;

  function errorText(field: string, code: string | undefined): string | undefined {
    if (code === undefined) return undefined;
    if (field === 'quoteNumbering' || field === 'invoiceNumbering') {
      return isNumberingProblem(code)
        ? t(`company.errors.numbering.${code}`)
        : t('company.errors.invalid');
    }
    if (field === 'paymentTermsDays') return t('company.errors.paymentTerms');
    if (field === 'privacyContact') return t('company.errors.email');
    if (field === 'directors') return t('company.errors.directors');
    switch (code) {
      case 'too_small':
        return t('company.errors.required');
      case 'too_big':
        return t('company.errors.tooLong');
      case 'format':
      case 'check-digit':
      case 'length':
      case 'mismatch':
        return t(`company.errors.${code}`);
      case 'custom':
        return t('company.errors.plainText');
      default:
        return t('company.errors.invalid');
    }
  }

  const change =
    <K extends keyof DetailsDraft>(field: K) =>
    (value: DetailsDraft[K]) => {
      setDetails((current) => (current === undefined ? current : { ...current, [field]: value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
      setSaved(undefined);
    };
  const changeBank = (field: BankField) => (value: string) => {
    setBank((current) => (current === undefined ? current : { ...current, [field]: value }));
    setBankErrors((current) => ({ ...current, [field]: undefined }));
    setSaved(undefined);
  };

  /** A text field of the details form. */
  const text = (
    field: Exclude<
      keyof DetailsDraft,
      'smallBusinessExempt' | 'fSkatt' | 'state' | 'municipalDays' | 'legalForm'
    >,
    options: {
      maxLength: number;
      ltr?: boolean;
      wide?: boolean;
      hint?: string;
      lines?: number;
      autoComplete?: string;
      type?: 'email';
      readOnly?: boolean;
    },
  ) => (
    <TextField
      id={fieldId(field)}
      label={label(field)}
      hint={options.hint ?? explain(field)}
      error={errorText(field, errors[field])}
      value={details[field]}
      onChange={change(field)}
      maxLength={options.maxLength}
      {...(options.ltr === true ? { ltr: true } : {})}
      {...(options.wide === true ? { wide: true } : {})}
      {...(options.lines === undefined ? {} : { lines: options.lines })}
      {...(options.autoComplete === undefined ? {} : { autoComplete: options.autoComplete })}
      {...(options.type === undefined ? {} : { type: options.type, inputMode: 'email' as const })}
    />
  );

  const saveRow = (part: Part) => (
    <div className="company-save">
      <button
        type="submit"
        className="button-primary"
        disabled={busy === 'details' || busy === 'bank'}
        aria-busy={busy === (part === 'bank' ? 'bank' : 'details')}
      >
        {busy === (part === 'bank' ? 'bank' : 'details')
          ? t('company.saving')
          : part === 'bank'
            ? t('company.bank.save')
            : t('company.save')}
      </button>
      <p className="company-saved" role="status">
        {saved === part ? (part === 'bank' ? t('company.bank.saved') : t('company.saved')) : ''}
      </p>
    </div>
  );

  const codePrompt = (intro: string) => (
    <div className="company-reauth">
      <h4 className="company-reauth-title">{t('identity.twoFactor.reauth.title')}</h4>
      <p className="members-card-intro">{intro}</p>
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
  );

  let problemText = '';
  if (problem === 'throttled') problemText = t('identity.twoFactor.reauth.throttled');
  else if (problem === 'countryLocked') problemText = t('company.country.locked', { company });
  else if (problem !== undefined) problemText = t(`company.errors.${problem}`);

  const missingLabel = (field: MissingField) =>
    field === 'taxIds' || field === 'bankAccount'
      ? t(`company.ready.${field}`)
      : labelText(fieldOfMissing[field]);

  const legalFormOptions = legalForms.map((value) => ({
    value,
    label: t(`company.legalForms.${value}`),
  }));
  const stateOptions = (Object.keys(germanStateNames) as GermanState[])
    .map((value) => ({ value, label: germanStateNames[value] }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));

  return (
    <div className="members-page company-page">
      <div className="members-header">
        <h2 className="members-title">{title}</h2>
        <p className="members-intro">{t('company.intro', { company })}</p>
      </div>

      {problem !== undefined && (
        <p ref={alertBox} tabIndex={-1} className="form-alert" role="alert">
          {problemText}
        </p>
      )}

      {moved && (
        <p className="form-notice" role="status">
          {t('company.country.changed', { company, country: countryName(country) })}
        </p>
      )}

      {view.missing.length > 0 && (
        <section className="card members-card company-ready" aria-labelledby={`${id}-ready`}>
          <h3 id={`${id}-ready`} className="members-card-title">
            {t('company.ready.title')}
          </h3>
          <p className="members-card-intro">{t('company.ready.intro')}</p>
          <ul className="company-missing">
            {view.missing.map((field) => (
              <li key={field}>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => focusField(fieldOfMissing[field])}
                >
                  <bdi>{missingLabel(field)}</bdi>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card members-card" aria-labelledby={`${id}-company`}>
        <h3 id={`${id}-company`} className="members-card-title">
          {t('company.sections.company')}
        </h3>
        <div className="company-logo-field">
          <p className="field-label" id={`${id}-logo-label`}>
            {t('company.logo.label')}
          </p>
          <div className="company-logo-row">
            <div className="company-logo-frame">
              {view.logo === null ? (
                <span className="company-logo-none">{t('company.logo.none')}</span>
              ) : (
                <img
                  className="company-logo"
                  src={`${apiBase}/company/logo?v=${view.logo}`}
                  alt={t('company.logo.alt', { company })}
                />
              )}
            </div>
            <div className="button-row company-logo-actions">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg"
                className="visually-hidden"
                id={`${id}-logo`}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file !== undefined) void uploadLogo(file);
                }}
              />
              <button
                ref={uploadButton}
                type="button"
                className="button-secondary"
                disabled={busy === 'logo'}
                aria-busy={busy === 'logo'}
                aria-describedby={`${id}-logo-hint${logoProblem === undefined && logoWait === undefined ? '' : ` ${id}-logo-error`}`}
                onClick={() => fileInput.current?.click()}
              >
                <ImageUp className="button-icon" aria-hidden="true" />
                {busy === 'logo'
                  ? t('company.logo.uploading')
                  : view.logo === null
                    ? t('company.logo.upload')
                    : t('company.logo.replace')}
              </button>
              {view.logo !== null && (
                <button
                  type="button"
                  className="button-secondary"
                  disabled={busy === 'logo'}
                  onClick={() => void removeLogo()}
                >
                  <Trash2 className="button-icon" aria-hidden="true" />
                  {t('company.logo.remove')}
                </button>
              )}
            </div>
          </div>
          <p id={`${id}-logo-hint`} className="field-hint">
            {t('company.logo.hint')}
          </p>
          {(logoProblem !== undefined || logoWait !== undefined) && (
            <p id={`${id}-logo-error`} className="field-error" role="alert">
              {logoWait === undefined
                ? t(`company.logo.errors.${logoProblem ?? 'failed'}`)
                : t('company.logo.errors.limit', { time: minutesAndSeconds(logoWait) })}
            </p>
          )}
        </div>
        <form noValidate onSubmit={(event) => void saveDetails(event, 'company')}>
          <div className="company-fields">
            {text('name', { maxLength: 100, wide: true, hint: t('company.hints.name') })}
            {text('street', { maxLength: 100, wide: true, autoComplete: 'address-line1' })}
            {text('street2', { maxLength: 100, wide: true, autoComplete: 'address-line2' })}
            {text('postalCode', {
              maxLength: 10,
              ltr: true,
              autoComplete: 'postal-code',
              hint: t(`company.hints.postalCode.${country}`),
            })}
            {text('city', { maxLength: 60, autoComplete: 'address-level2' })}
            {text('paymentTermsDays', {
              maxLength: 3,
              ltr: true,
              hint: t('company.hints.paymentTermsDays'),
            })}
            {text('privacyContact', {
              maxLength: 254,
              wide: true,
              ltr: true,
              type: 'email',
              hint: t('company.hints.privacyContact'),
            })}
          </div>
          {saveRow('company')}
        </form>
      </section>

      <section className="card members-card" aria-labelledby={`${id}-taxes`}>
        <h3 id={`${id}-taxes`} className="members-card-title">
          {t('company.sections.taxes')}
        </h3>
        <form noValidate onSubmit={(event) => void saveDetails(event, 'taxes')}>
          <div className="company-fields">
            {country === 'DE' && (
              <>
                <SelectField<GermanState>
                  id={fieldId('state')}
                  label={label('state')}
                  hint={explain('state')}
                  error={errorText('state', errors.state)}
                  value={details.state}
                  options={stateOptions}
                  placeholder={t('company.choose')}
                  onChange={change('state')}
                />
                <SelectField<LegalForm>
                  id={fieldId('legalForm')}
                  label={label('legalForm')}
                  hint={explain('legalForm')}
                  error={errorText('legalForm', errors.legalForm)}
                  value={details.legalForm}
                  options={legalFormOptions}
                  placeholder={t('company.choose')}
                  onChange={change('legalForm')}
                />
                <MunicipalDays
                  company={company}
                  state={details.state === '' ? null : details.state}
                  chosen={details.municipalDays}
                  onChange={change('municipalDays')}
                />
              </>
            )}
            {text('taxNumber', { maxLength: 64, ltr: true })}
            {!(country === 'SE' && details.smallBusinessExempt) &&
              text('vatNumber', { maxLength: 64, ltr: true })}
            <CheckField
              id={fieldId('smallBusinessExempt')}
              label={label('smallBusinessExempt')}
              hint={explain('smallBusinessExempt')}
              checked={details.smallBusinessExempt}
              onChange={change('smallBusinessExempt')}
            />
            {country === 'SE' && (
              <CheckField
                id={fieldId('fSkatt')}
                label={label('fSkatt')}
                hint={explain('fSkatt')}
                checked={details.fSkatt}
                onChange={change('fSkatt')}
              />
            )}
            {gmbh && (
              <>
                {text('seat', { maxLength: 60 })}
                {text('registerCourt', { maxLength: 100 })}
                {text('registerNumber', { maxLength: 40, ltr: true })}
                {text('directors', { maxLength: 1100, wide: true, lines: 3 })}
                {text('supervisoryChair', { maxLength: 100 })}
              </>
            )}
          </div>
          {saveRow('taxes')}
        </form>
      </section>

      <section className="card members-card" aria-labelledby={`${id}-bank`}>
        <h3 id={`${id}-bank`} className="members-card-title">
          {t('company.sections.bank')}
        </h3>
        <p className="members-card-intro">{t('company.bank.intro')}</p>
        <form noValidate onSubmit={saveBank}>
          <div className="company-fields">
            {country === 'SE' &&
              (['bankgiro', 'plusgiro'] as const).map((field) => (
                <TextField
                  key={field}
                  id={fieldId(field)}
                  label={label(field)}
                  hint={explain(field)}
                  error={errorText(field, bankErrors[field])}
                  value={bank[field]}
                  onChange={changeBank(field)}
                  maxLength={64}
                  ltr
                />
              ))}
            <TextField
              id={fieldId('iban')}
              label={t('company.fields.iban')}
              hint={t('company.hints.iban')}
              error={errorText('iban', bankErrors.iban)}
              value={bank.iban}
              onChange={changeBank('iban')}
              maxLength={64}
              ltr
              wide
            />
            <TextField
              id={fieldId('bic')}
              label={t('company.fields.bic')}
              hint={t('company.hints.bic')}
              error={errorText('bic', bankErrors.bic)}
              value={bank.bic}
              onChange={changeBank('bic')}
              maxLength={64}
              ltr
            />
          </div>
          {pending?.kind !== 'bank' && saveRow('bank')}
        </form>
        {pending?.kind === 'bank' && codePrompt(t('company.bank.reauthIntro'))}
      </section>

      <section className="card members-card" aria-labelledby={`${id}-numbers`}>
        <h3 id={`${id}-numbers`} className="members-card-title">
          {t('company.sections.numbers')}
        </h3>
        <p className="members-card-intro">{t('company.hints.numbering')}</p>
        <form noValidate onSubmit={(event) => void saveDetails(event, 'numbers')}>
          <div className="company-fields">
            {(['quoteNumbering', 'invoiceNumbering'] as const).map((field) => {
              const kind = field === 'quoteNumbering' ? 'quote' : 'invoice';
              const locked = view.numberingLocked[kind];
              return locked ? (
                <div key={field} className="field">
                  <p className="field-label">{t(`company.fields.${field}`)}</p>
                  <p className="company-locked-value" dir="ltr">
                    {details[field]}
                  </p>
                  <p className="field-hint">{t('company.numbering.locked')}</p>
                </div>
              ) : (
                <div key={field} className="company-numbering">
                  {text(field, {
                    maxLength: 30,
                    ltr: true,
                    hint: t('company.numbering.next', { number: view.nextNumbers[kind] }),
                  })}
                </div>
              );
            })}
          </div>
          {saveRow('numbers')}
        </form>
      </section>

      <section className="card members-card" aria-labelledby={`${id}-country`}>
        <h3 id={`${id}-country`} className="members-card-title">
          {t('company.sections.country')}
        </h3>
        <p className="company-country">
          {t('company.country.current', { company, country: countryName(country) })}
        </p>
        {view.countryLocked ? (
          <p className="members-card-intro">{t('company.country.locked', { company })}</p>
        ) : !moving ? (
          <div className="button-row">
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setMoved(false);
                setMoving(true);
              }}
            >
              {t('company.country.change', { country: countryName(otherCountry) })}
            </button>
          </div>
        ) : pending?.kind === 'country' ? (
          codePrompt(t('company.country.reauthIntro', { country: countryName(otherCountry) }))
        ) : (
          <div className="company-move">
            <p className="members-card-intro">
              {t('company.country.explain', { country: countryName(otherCountry) })}
            </p>
            <div className="button-row">
              <button
                type="button"
                className="button-primary company-move-confirm"
                disabled={busy === 'country'}
                aria-busy={busy === 'country'}
                onClick={() => void moveTo(otherCountry)}
              >
                {t('company.country.confirm', { country: countryName(otherCountry) })}
              </button>
              <button type="button" className="button-secondary" onClick={() => setMoving(false)}>
                {t('company.country.cancel')}
              </button>
            </div>
          </div>
        )}
      </section>

      <CompanyDataSections
        apiBase={apiBase}
        workspace={workspace}
        company={company}
        onSessionEnded={sessionEnded}
        onForbidden={() => setLoad('forbidden')}
      />
    </div>
  );
}

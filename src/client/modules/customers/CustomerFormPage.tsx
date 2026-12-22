// Adding and editing a customer (SPEC-customers §3, §10, T32), at /c/<workspace>/customers/new and
// …/customers/<id>/edit: one form.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - Before saving it says what saving would remove: a person has no contact person or VAT ID, and
//   only an EU country has VAT IDs.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { Country } from '../../../shared/customers/countries.ts';
import {
  canHaveVatId,
  customerKinds,
  emptyCustomer,
  type Customer,
  type CustomerSave,
} from '../../../shared/customers/customer.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { euVatExample } from '../../../shared/jurisdiction/eu-vat.ts';
import { SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { loginHref } from '../identity/paths.ts';
import { useSession, type LoginState } from '../identity/session.tsx';
import {
  addTags,
  bodyOf,
  checkCustomer,
  draftOf,
  losesOnSave,
  sameDraft,
  type CustomerDraft,
} from './draft.ts';
import { countryName, countryOptions } from './format.ts';
import { customerHref, customersHref, type CustomersState, type CustomerState } from './paths.ts';
import { TagsField } from './TagsField.tsx';

type Load = 'loading' | 'ready' | 'gone' | 'failed' | 'archived';
type Problem = 'failed' | 'conflict' | 'archived';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder = [
  'name',
  'contactPerson',
  'email',
  'phone',
  'street',
  'street2',
  'postalCode',
  'city',
  'country',
  'vatId',
  'tags',
] as const satisfies readonly (keyof CustomerDraft)[];

export default function CustomerFormPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', id: customerId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const adding = customerId === undefined;
  const path = `${apiBase}/customers${adding ? '' : `/${encodeURIComponent(customerId)}`}`;
  const { list } = (location.state ?? {}) as CustomerState;
  const canManage = can(session.role, 'customers:manage');

  const [load, setLoad] = useState<Load>(adding ? 'ready' : 'loading');
  const [attempt, setAttempt] = useState(0);
  const [original, setOriginal] = useState<{ draft: CustomerDraft; updatedAt: string }>(() => ({
    draft: draftOf(emptyCustomer(session.workspace.country)),
    updatedAt: '',
  }));
  const [draft, setDraft] = useState(original.draft);
  const [errors, setErrors] = useState<FieldCodes>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once a save has gone through, so leaving for the customer's page doesn't ask.
  const saved = useRef(false);

  const heading = adding
    ? t('customers.form.newTitle')
    : t('customers.form.editTitle', { name: original.draft.name });
  const titled = adding || load === 'ready';
  useEffect(() => {
    if (titled) document.title = `${heading} · ${t('platform.app.name')}`;
  }, [titled, heading, t]);

  const sessionEnded = useCallback(() => {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }, [navigate, workspace]);

  const start = useCallback((customer: Customer) => {
    const current = { draft: draftOf(customer), updatedAt: customer.updatedAt };
    setOriginal(current);
    setDraft(current.draft);
    setErrors({});
    setLoad(customer.archivedAt === null ? 'ready' : 'archived');
  }, []);

  useEffect(() => {
    if (adding || !canManage) return;
    let current = true;
    setLoad('loading');
    api
      .get<Customer>(path)
      .then((customer) => {
        if (current) start(customer);
      })
      .catch((error: unknown) => {
        if (!current) return;
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 401) sessionEnded();
        else setLoad(status === 404 || status === 422 ? 'gone' : 'failed');
      });
    return () => {
      current = false;
    };
  }, [adding, canManage, path, attempt, start, sessionEnded]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () => !saved.current && !sameDraft(draft, original.draft),
    [draft, original],
  );

  const backTo = adding
    ? {
        to: `${customersHref(workspace)}${list?.query ?? ''}`,
        state: { search: list?.search ?? '' } satisfies CustomersState,
      }
    : {
        to: customerHref(workspace, customerId),
        state: (list === undefined ? {} : { list }) satisfies CustomerState,
      };

  if (!canManage || load === 'gone' || load === 'failed' || load === 'archived') {
    const [title, body] = !canManage
      ? [
          t('customers.form.noAccessTitle'),
          t('customers.form.noAccess', { company: session.workspace.name }),
        ]
      : {
          gone: [t('customers.detail.goneTitle'), t('customers.detail.gone')],
          archived: [heading, t('customers.form.isArchived')],
          failed: [t('customers.detail.failedTitle'), t('customers.detail.failed')],
        }[load as 'gone' | 'archived' | 'failed'];
    return (
      <section className="card members-blocked" aria-labelledby={`${id}-blocked`}>
        <h2 id={`${id}-blocked`} className="members-title">
          {title}
        </h2>
        <p className="members-intro">{body}</p>
        <div className="button-row">
          {canManage && load === 'failed' && (
            <button
              type="button"
              className="button-secondary"
              onClick={() => setAttempt((count) => count + 1)}
            >
              {t('identity.twoFactor.retry')}
            </button>
          )}
          {canManage && load === 'archived' ? (
            <Link to={backTo.to} state={backTo.state} className="button-secondary">
              {t('customers.form.openCustomer')}
            </Link>
          ) : (
            <Link to={customersHref(workspace)} className="text-link">
              {t('customers.back')}
            </Link>
          )}
        </div>
      </section>
    );
  }
  if (load === 'loading') {
    return (
      <p className="page-loading" role="status">
        {t('customers.detail.loading')}
      </p>
    );
  }

  function edit(change: Partial<CustomerDraft>): void {
    setDraft((current) => ({ ...current, ...change }));
    setNowCurrent(false);
    setErrors((current) => {
      const rest = { ...current };
      for (const field of Object.keys(change)) delete rest[field === 'typedTag' ? 'tags' : field];
      // Another country has another postal code and VAT ID.
      if ('country' in change) {
        delete rest['postalCode'];
        delete rest['vatId'];
      }
      return rest;
    });
  }

  function showErrors(codes: FieldCodes): void {
    setErrors(codes);
    const first = fieldOrder.find((field) => codes[field] !== undefined);
    if (first === undefined) setProblem('failed');
    else document.getElementById(`${id}-${first}`)?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setProblem(undefined);
    setNowCurrent(false);
    // A tag typed but not yet added is meant to be saved too.
    const added = addTags(draft.tags, draft.typedTag);
    if (added.problem !== undefined) {
      showErrors({ ...checkCustomer(draft), tags: added.problem });
      return;
    }
    const whole: CustomerDraft = { ...draft, tags: added.tags, typedTag: '' };
    setDraft(whole);
    const wrong = checkCustomer(whole);
    if (wrong !== undefined) {
      showErrors(wrong);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const body = bodyOf(whole);
      const customer = adding
        ? await api.post<Customer>(path, body)
        : await api.put<Customer>(path, {
            ...body,
            updatedAt: original.updatedAt,
          } satisfies CustomerSave);
      saved.current = true;
      void navigate(customerHref(workspace, customer.id), {
        replace: true,
        state: {
          ...(list === undefined ? {} : { list }),
          done: adding ? 'added' : 'saved',
        } satisfies CustomerState,
      });
    } catch (error) {
      if (!(error instanceof ApiError)) setProblem('failed');
      else if (error.status === 401) sessionEnded();
      else if (error.status === 422) showErrors(fieldCodesFromServer(error.fields));
      else if (error.status === 404) setLoad('gone');
      else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
      else if (error.code === 'CUSTOMER_ARCHIVED') setProblem('archived');
      else setProblem('failed');
    } finally {
      setBusy(false);
    }
  }

  async function takeCurrent(): Promise<void> {
    setBusy(true);
    try {
      start(await api.get<Customer>(path));
      setProblem(undefined);
      setNowCurrent(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) sessionEnded();
      else if (error instanceof ApiError && error.status === 404) setLoad('gone');
      else setProblem('failed');
    } finally {
      setBusy(false);
    }
  }

  function errorOf(field: (typeof fieldOrder)[number]): string | undefined {
    const code = errors[field];
    if (code === undefined) return undefined;
    switch (field) {
      case 'name':
        return code === 'too_small'
          ? t('customers.form.errors.name')
          : t('customers.form.errors.invalid');
      case 'email':
        return t('customers.form.errors.email');
      case 'phone':
        return t('customers.form.errors.phone');
      case 'postalCode':
        return t('customers.form.errors.postalCode', {
          country: countryName(draft.country, language),
        });
      case 'vatId':
        return code === 'check-digit'
          ? t('customers.form.errors.vatIdCheckDigit')
          : t('customers.form.errors.vatIdFormat');
      case 'tags':
        return code === 'tagLength' || code === 'tagCount'
          ? t(`customers.form.errors.${code}`)
          : t('customers.form.errors.invalid');
      default:
        return t('customers.form.errors.invalid');
    }
  }

  const company = draft.kind === 'company';
  const withVatId = canHaveVatId(draft);
  const loses = losesOnSave(draft);
  const common = (field: Exclude<(typeof fieldOrder)[number], 'tags' | 'country'>) => ({
    id: `${id}-${field}`,
    value: draft[field],
    error: errorOf(field),
    onChange: (value: string) => edit({ [field]: value }),
  });

  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">
          <bdi>{heading}</bdi>
        </h2>
        {adding && <p className="members-intro">{t('customers.form.newIntro')}</p>}
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>
            {problem === 'conflict' && t('customers.form.conflict')}
            {problem === 'archived' && t('customers.form.isArchived')}
            {problem === 'failed' && t('customers.form.failed')}
          </p>
          {problem === 'conflict' && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => void takeCurrent()}
            >
              {t('customers.form.showCurrent')}
            </button>
          )}
          {problem === 'archived' && (
            <Link to={backTo.to} state={backTo.state} className="button-secondary">
              {t('customers.form.openCustomer')}
            </Link>
          )}
        </div>
      )}
      {nowCurrent && (
        <p className="form-notice" role="status">
          {t('customers.form.nowCurrent')}
        </p>
      )}

      <form className="customer-form-parts" noValidate onSubmit={(event) => void save(event)}>
        <section className="card members-card" aria-labelledby={`${id}-who`}>
          <h3 id={`${id}-who`} className="members-card-title">
            {t('customers.form.whoTitle')}
          </h3>
          <div className="company-fields">
            <fieldset className="field field-wide customer-kinds">
              <legend className="field-label">{t('customers.form.kind')}</legend>
              {customerKinds.map((kind) => (
                <label key={kind} className="check">
                  <input
                    type="radio"
                    name={`${id}-kind`}
                    checked={draft.kind === kind}
                    onChange={() => edit({ kind })}
                  />
                  <span>{t(`customers.kinds.${kind}`)}</span>
                </label>
              ))}
            </fieldset>
            <p className="customer-loses field-wide" role="status">
              {loses === 'person' ? t('customers.form.personLoses') : ''}
            </p>
            <TextField
              {...common('name')}
              label={company ? t('customers.form.companyName') : t('customers.form.name')}
              maxLength={100}
              wide={!company}
            />
            {company && (
              <TextField
                {...common('contactPerson')}
                label={t('customers.form.contactPerson')}
                maxLength={100}
              />
            )}
            <TextField
              {...common('email')}
              label={t('customers.form.email')}
              type="email"
              inputMode="email"
              maxLength={254}
              ltr
            />
            <TextField
              {...common('phone')}
              label={t('customers.form.phone')}
              type="tel"
              inputMode="tel"
              maxLength={30}
              ltr
            />
            <TagsField
              id={`${id}-tags`}
              apiBase={apiBase}
              tags={draft.tags}
              typed={draft.typedTag}
              error={errorOf('tags')}
              onChange={edit}
              onProblem={(found) => setErrors((current) => ({ ...current, tags: found }))}
            />
          </div>
        </section>

        <section className="card members-card" aria-labelledby={`${id}-address`}>
          <h3 id={`${id}-address`} className="members-card-title">
            {withVatId ? t('customers.form.addressTitle') : t('customers.form.addressOnlyTitle')}
          </h3>
          <div className="company-fields">
            <TextField {...common('street')} label={t('customers.form.street')} maxLength={100} />
            <TextField {...common('street2')} label={t('customers.form.street2')} maxLength={100} />
            <TextField
              {...common('postalCode')}
              label={t('customers.form.postalCode')}
              maxLength={12}
              ltr
            />
            <TextField {...common('city')} label={t('customers.form.city')} maxLength={60} />
            <SelectField<Country>
              id={`${id}-country`}
              label={t('customers.form.country')}
              value={draft.country}
              options={countryOptions(language)}
              onChange={(country) => {
                if (country !== '') edit({ country });
              }}
            />
            {withVatId && (
              <TextField
                {...common('vatId')}
                label={t('customers.form.vatId')}
                hint={t('customers.form.vatIdHint', { example: euVatExample(draft.country) })}
                maxLength={20}
                ltr
              />
            )}
            <p className="customer-loses field-wide" role="status">
              {loses === 'country'
                ? t('customers.form.countryLoses', {
                    country: countryName(draft.country, language),
                  })
                : ''}
            </p>
          </div>
        </section>

        <div className="company-save">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
            {busy && t('customers.form.saving')}
            {!busy && (adding ? t('customers.form.saveNew') : t('customers.form.save'))}
          </button>
          <Link to={backTo.to} state={backTo.state} className="button-secondary">
            {t('customers.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}

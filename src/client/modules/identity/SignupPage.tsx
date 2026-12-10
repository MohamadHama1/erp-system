// Company sign-up (SPEC-identity §6, T18). The server has the final say on every field; this page
// only spares people a round trip for the obvious mistakes, and shows the server's answers next to
// the right field.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { signupRequestBody, type WorkspaceStatus } from '../../../shared/identity/signup.ts';
import {
  checkWorkspaceAddress,
  normalizeWorkspaceAddress,
} from '../../../shared/identity/workspace-address.ts';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';

type FieldName = 'companyName' | 'workspace' | 'country' | 'name' | 'email' | 'password';

interface Fields {
  companyName: string;
  workspace: string;
  country: 'SE' | 'DE';
  name: string;
  email: string;
  password: string;
  /** The honeypot: people never see it, bots fill it in. */
  website: string;
}

const empty: Fields = {
  companyName: '',
  workspace: '',
  country: 'SE',
  name: '',
  email: '',
  password: '',
  website: '',
};

type ShownStatus = WorkspaceStatus | 'checking';
type FormAlert = 'formExpired' | 'rateLimited' | 'failed';

const passwordProblems = new Set(['too-short', 'too-long', 'breached', 'personal']);
const workspaceProblems = new Set(['taken', 'look-alike', 'format', 'reserved']);

export default function SignupPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const [fields, setFields] = useState<Fields>(empty);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [status, setStatus] = useState<ShownStatus | undefined>();
  const [alert, setAlert] = useState<FormAlert | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | undefined>();
  const [formToken, setFormToken] = useState<string | undefined>();
  const latestCheck = useRef(0);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    document.title = `${t('identity.signup.title')} · ${t('platform.app.name')}`;
  }, [t]);

  // The signed time the form was handed out (the bot check, §6). A new one after each sign-up.
  useEffect(() => {
    if (sentTo !== undefined) return;
    api
      .get<{ formToken: string }>('/api/signup/form')
      .then(({ formToken: token }) => setFormToken(token))
      .catch(() => setAlert('failed'));
  }, [sentTo]);

  // The workspace address: the format and reserved words right away, availability after a pause.
  useEffect(() => {
    const address = normalizeWorkspaceAddress(fields.workspace);
    if (address === '') {
      setStatus(undefined);
      return;
    }
    const local = checkWorkspaceAddress(address);
    if (!local.ok) {
      setStatus(local.reason);
      return;
    }
    setStatus('checking');
    const check = ++latestCheck.current;
    const timer = setTimeout(() => {
      api
        .get<{ status: WorkspaceStatus }>(
          `/api/workspaces/available?address=${encodeURIComponent(address)}`,
        )
        .then((result) => {
          if (check === latestCheck.current) setStatus(result.status);
        })
        .catch(() => {
          if (check === latestCheck.current) setStatus(undefined);
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [fields.workspace]);

  const set =
    (name: keyof Fields) =>
    (event: { target: { value: string } }): void => {
      setFields((current) => ({ ...current, [name]: event.target.value }));
      if (name !== 'website') setErrors((current) => ({ ...current, [name]: undefined }));
    };

  /** The message for a field's error code, from the server or from the checks here. */
  function message(field: FieldName, code: string): string {
    if (field === 'password' && passwordProblems.has(code)) {
      return t(`identity.signup.passwordProblem.${code as 'breached'}`);
    }
    if (field === 'workspace' && workspaceProblems.has(code)) {
      return t(`identity.signup.workspaceStatus.${code as 'taken'}`);
    }
    if (field === 'email' && code !== 'too_small') return t('identity.signup.invalidEmail');
    return t('identity.signup.required');
  }

  function focusFirstError(found: Partial<Record<FieldName, string>>): void {
    const first = (Object.keys(found) as FieldName[])[0];
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    const body = { ...fields, language, formToken: formToken ?? '' };

    // The same schema the server uses, for the required fields and the email format.
    const parsed = signupRequestBody.safeParse(body);
    if (!parsed.success) {
      const found: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as FieldName;
        found[field] ??= issue.code;
      }
      setErrors(found);
      focusFirstError(found);
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/api/signup', body);
      setSentTo(parsed.data.email);
      setFields(empty);
      setFormToken(undefined);
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        if (error.fields['body.formToken'] !== undefined) {
          setAlert('formExpired');
          return;
        }
        const found: Partial<Record<FieldName, string>> = {};
        for (const [path, code] of Object.entries(error.fields)) {
          found[path.replace(/^body\./, '') as FieldName] = code;
        }
        setErrors(found);
        focusFirstError(found);
      } else if (error instanceof ApiError && error.status === 429) {
        setAlert('rateLimited');
      } else {
        setAlert('failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (sentTo !== undefined) {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-sent`}>
        <h1 id={`${id}-sent`} className="auth-title">
          {t('identity.signup.checkEmailTitle')}
        </h1>
        <p className="auth-intro" role="status">
          {t('identity.signup.checkEmailBody', { email: sentTo })}
        </p>
        <button type="button" className="text-link" onClick={() => setSentTo(undefined)}>
          {t('identity.signup.useAnotherEmail')}
        </button>
      </section>
    );
  }

  const fieldProps = (name: FieldName) => ({
    id: `${id}-${name}`,
    name,
    'aria-invalid': errors[name] !== undefined,
    'aria-describedby': [`${id}-${name}-hint`, errors[name] ? `${id}-${name}-error` : '']
      .filter(Boolean)
      .join(' '),
  });

  const fieldError = (name: FieldName) =>
    errors[name] === undefined ? null : (
      <p id={`${id}-${name}-error`} className="field-error">
        {message(name, errors[name])}
      </p>
    );

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {t('identity.signup.title')}
      </h1>
      <p className="auth-intro">{t('identity.signup.intro')}</p>

      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.signup.${alert}`)}
        </p>
      )}

      <form ref={form} noValidate onSubmit={(event) => void submit(event)}>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-companyName`}>
            {t('identity.signup.companyName')}
          </label>
          <input
            {...fieldProps('companyName')}
            className="input"
            autoComplete="organization"
            maxLength={100}
            value={fields.companyName}
            onChange={set('companyName')}
          />
          <span id={`${id}-companyName-hint`} hidden />
          {fieldError('companyName')}
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-workspace`}>
            {t('identity.signup.workspace')}
          </label>
          <div className="input-group" dir="ltr">
            <span className="input-prefix" aria-hidden="true">
              <span className="input-prefix-host">{window.location.host}</span>
              {'/c/'}
            </span>
            <input
              {...fieldProps('workspace')}
              className="input"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={40}
              value={fields.workspace}
              onChange={set('workspace')}
            />
          </div>
          <p id={`${id}-workspace-hint`} className="field-hint">
            {t('identity.signup.workspaceHint')}
          </p>
          {errors.workspace === undefined && (
            <p className="field-status" data-status={status} aria-live="polite">
              {status === undefined ? '' : t(`identity.signup.workspaceStatus.${status}`)}
            </p>
          )}
          {fieldError('workspace')}
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-country`}>
            {t('identity.signup.country')}
          </label>
          <select
            {...fieldProps('country')}
            className="input"
            value={fields.country}
            onChange={set('country')}
          >
            <option value="SE">{t('identity.signup.countries.SE')}</option>
            <option value="DE">{t('identity.signup.countries.DE')}</option>
          </select>
          <p id={`${id}-country-hint`} className="field-hint">
            {t('identity.signup.countryHint')}
          </p>
          {fieldError('country')}
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-name`}>
            {t('identity.signup.name')}
          </label>
          <input
            {...fieldProps('name')}
            className="input"
            autoComplete="name"
            maxLength={100}
            value={fields.name}
            onChange={set('name')}
          />
          <span id={`${id}-name-hint`} hidden />
          {fieldError('name')}
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-email`}>
            {t('identity.signup.email')}
          </label>
          <input
            {...fieldProps('email')}
            className="input"
            type="email"
            dir="ltr"
            autoComplete="email"
            maxLength={254}
            value={fields.email}
            onChange={set('email')}
          />
          <span id={`${id}-email-hint`} hidden />
          {fieldError('email')}
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-password`}>
            {t('identity.signup.password')}
          </label>
          <input
            {...fieldProps('password')}
            className="input"
            type="password"
            autoComplete="new-password"
            maxLength={1024}
            value={fields.password}
            onChange={set('password')}
          />
          <p id={`${id}-password-hint`} className="field-hint">
            {t('identity.signup.passwordHint')}
          </p>
          {fieldError('password')}
        </div>

        <div className="honeypot" aria-hidden="true">
          <label htmlFor={`${id}-website`}>{t('identity.signup.honeypot')}</label>
          <input
            id={`${id}-website`}
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={fields.website}
            onChange={set('website')}
          />
        </div>

        <button
          type="submit"
          className="button-primary"
          disabled={submitting || formToken === undefined}
        >
          {submitting ? t('identity.signup.submitting') : t('identity.signup.submit')}
        </button>
      </form>
    </section>
  );
}

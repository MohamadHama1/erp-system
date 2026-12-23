// Changing someone's work details (SPEC-staff §3, T34), at /c/<workspace>/staff/<id>/edit, for
// Owners only.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - Only the people who can be this person's manager are offered: the same rule the server checks.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import {
  belowMinimum,
  firstStart,
  lastStart,
  maxLeaveHalfDays,
  minimumLeaveHalfDays,
  type StaffList,
  type StaffProfile,
} from '../../../shared/staff/profile.ts';
import { DateField, SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import {
  bodyOf,
  daysText,
  draftCodes,
  draftOf,
  managersFor,
  sameDraft,
  type ProfileDraft,
} from './draft.ts';
import { profileHref, staffHref, type ProfileState } from './paths.ts';
import { Blocked, NotLoaded, useLoaded } from '../../components/useLoaded.tsx';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder = [
  'position',
  'managerId',
  'startDate',
  'leaveDays',
  'phone',
] as const satisfies readonly (keyof ProfileDraft)[];

export default function StaffFormPage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  if (!can(session.role, 'staff:manage')) {
    return (
      <Blocked
        title={t('staff.form.noAccessTitle')}
        text={t('staff.form.noAccess', { company: session.workspace.name })}
      >
        <Link to={staffHref(workspace)} className="text-link">
          {t('staff.back')}
        </Link>
      </Blocked>
    );
  }
  return <LoadedForm />;
}

/** Everyone is loaded, not only the person: the form offers the others as their manager. */
function LoadedForm() {
  const { t } = useTranslation();
  const { workspace = '', id = '' } = useParams();
  const staff = useLoaded<StaffList>(`/api/c/${encodeURIComponent(workspace)}/staff`);
  const people = staff.data?.people ?? [];
  const person = people.find((one) => one.id === id);
  if (staff.load !== 'ready' || person === undefined) {
    return (
      <NotLoaded
        load={staff.load === 'ready' ? 'gone' : staff.load}
        retry={staff.retry}
        back={
          <Link to={staffHref(workspace)} className="text-link">
            {t('staff.back')}
          </Link>
        }
      />
    );
  }
  return (
    <ProfileForm
      person={person}
      people={people}
      onReload={staff.set}
      onGone={staff.gone}
      onSessionEnded={staff.sessionEnded}
    />
  );
}

interface ProfileFormProps {
  person: StaffProfile;
  people: readonly StaffProfile[];
  onReload: (list: StaffList) => void;
  onGone: () => void;
  onSessionEnded: () => void;
}

function ProfileForm({ person, people, onReload, onGone, onSessionEnded }: ProfileFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const id = useId();
  const listPath = `/api/c/${encodeURIComponent(workspace)}/staff`;
  const { country } = session.workspace;

  const [original, setOriginal] = useState(() => draftOf(person, language));
  const [draft, setDraft] = useState(original);
  const [errors, setErrors] = useState<FieldCodes>({});
  const [problem, setProblem] = useState<'failed' | 'conflict' | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once a save has gone through, so leaving for the profile doesn't ask.
  const saved = useRef(false);

  const heading = t('staff.form.title', { name: person.name });
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () => !saved.current && !sameDraft(draft, original),
    [draft, original],
  );

  function edit(change: Partial<ProfileDraft>): void {
    setDraft((current) => ({ ...current, ...change }));
    setNowCurrent(false);
    setErrors((current) => {
      const rest = { ...current };
      for (const field of Object.keys(change)) delete rest[field];
      return rest;
    });
  }

  function showErrors(codes: FieldCodes): void {
    setErrors(codes);
    const first = fieldOrder.find((field) => codes[field] !== undefined);
    if (first === undefined) setProblem('failed');
    else document.getElementById(`${id}-${first}`)?.focus();
  }

  /** The browser gives a half-typed date as an empty one, so it's asked directly. */
  function halfTypedDate(): boolean {
    const field = document.getElementById(`${id}-startDate`);
    return field instanceof HTMLInputElement && field.validity.badInput;
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setProblem(undefined);
    setNowCurrent(false);
    const checked = bodyOf(draft, person.updatedAt, country);
    const wrong = {
      ...('wrong' in checked ? checked.wrong : {}),
      ...(halfTypedDate() ? { startDate: 'format' } : {}),
    };
    if (!('body' in checked) || Object.keys(wrong).length > 0) {
      showErrors(wrong);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await api.put<StaffProfile>(`${listPath}/${person.id}`, checked.body);
      saved.current = true;
      void navigate(profileHref(workspace, person.id), {
        replace: true,
        state: { done: 'saved' } satisfies ProfileState,
      });
    } catch (error) {
      if (!(error instanceof ApiError)) setProblem('failed');
      else if (error.status === 401) onSessionEnded();
      else if (error.status === 422) showErrors(draftCodes(fieldCodesFromServer(error.fields)));
      else if (error.status === 404) onGone();
      else setProblem(error.code === 'CHANGED_MEANWHILE' ? 'conflict' : 'failed');
    } finally {
      setBusy(false);
    }
  }

  async function takeCurrent(): Promise<void> {
    setBusy(true);
    try {
      const list = await api.get<StaffList>(listPath);
      const current = list.people.find((one) => one.id === person.id);
      onReload(list);
      if (current === undefined) return; // the page says they're gone
      const now = draftOf(current, language);
      setOriginal(now);
      setDraft(now);
      setErrors({});
      setProblem(undefined);
      setNowCurrent(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      else setProblem('failed');
    } finally {
      setBusy(false);
    }
  }

  const minimum = daysText(minimumLeaveHalfDays(country), language);
  const errorOf = (field: (typeof fieldOrder)[number]): string | undefined => {
    const code = errors[field];
    if (code === undefined) return undefined;
    switch (field) {
      case 'managerId':
        return t('staff.form.errors.manager');
      case 'startDate':
        return t('staff.form.errors.startDate');
      case 'leaveDays':
        if (code === belowMinimum) return t('staff.form.errors.leaveMinimum', { minimum });
        return code === 'too_big'
          ? t('staff.form.errors.leaveMaximum', { maximum: daysText(maxLeaveHalfDays, language) })
          : t('staff.form.errors.leaveFormat', { example: daysText(55, language) });
      case 'phone':
        return t('customers.form.errors.phone');
      default:
        return t('customers.form.errors.invalid');
    }
  };
  const common = (field: (typeof fieldOrder)[number]) => ({
    id: `${id}-${field}`,
    value: draft[field],
    error: errorOf(field),
    onChange: (value: string) => edit({ [field]: value }),
  });
  const managers = managersFor(person, people, language);

  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">
          <bdi>{heading}</bdi>
        </h2>
        <p className="members-intro">{t('staff.form.intro', { name: person.name })}</p>
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>{t(problem === 'conflict' ? 'staff.form.conflict' : 'staff.form.failed')}</p>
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
        </div>
      )}
      {nowCurrent && (
        <p className="form-notice" role="status">
          {t('customers.form.nowCurrent')}
        </p>
      )}

      <form className="customer-form-parts" noValidate onSubmit={(event) => void save(event)}>
        <section className="card members-card" aria-labelledby={`${id}-details`}>
          <h3 id={`${id}-details`} className="members-card-title">
            {t('staff.detail.title')}
          </h3>
          <div className="company-fields">
            <TextField
              {...common('position')}
              label={t('staff.fields.position')}
              maxLength={100}
              wide={person.role === 'owner'}
            />
            {person.role !== 'owner' && (
              <SelectField<string>
                {...common('managerId')}
                label={t('staff.fields.manager')}
                hint={t(`staff.form.managerHint.${person.role}`)}
                placeholder={t('staff.form.noManager')}
                options={managers.map((one) => ({ value: one.id, label: one.name }))}
              />
            )}
            <DateField
              {...common('startDate')}
              label={t('staff.fields.startDate')}
              min={firstStart}
              max={lastStart}
            />
            <TextField
              {...common('leaveDays')}
              label={t('staff.fields.leaveDays')}
              hint={t('staff.form.leaveHint', { minimum })}
              inputMode="decimal"
              maxLength={6}
              ltr
            />
            <TextField
              {...common('phone')}
              label={t('staff.fields.phone')}
              type="tel"
              inputMode="tel"
              maxLength={30}
              ltr
            />
          </div>
        </section>
        <div className="company-save">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
            {busy ? t('customers.form.saving') : t('customers.form.save')}
          </button>
          <Link to={profileHref(workspace, person.id)} className="button-secondary">
            {t('customers.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}

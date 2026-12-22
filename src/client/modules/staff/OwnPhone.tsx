// The one thing people change in their own work details (SPEC-staff §3): their phone number at work.
// It opens in place. Escape or Cancel keeps the number as it was.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ownPhoneBody, type StaffProfile } from '../../../shared/staff/profile.ts';
import { TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { ApiError, api } from '../../lib/api.ts';

interface OwnPhoneProps {
  apiBase: string;
  phone: string | null;
  onSaved: (profile: StaffProfile) => void;
  onSessionEnded: () => void;
}

export function OwnPhone({ apiBase, phone, onSaved, onSessionEnded }: OwnPhoneProps) {
  const { t } = useTranslation();
  const id = useId();
  const [typed, setTyped] = useState<string | undefined>();
  const [problem, setProblem] = useState<'format' | 'failed' | undefined>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const open = useRef<HTMLButtonElement>(null);
  // Once the form has been opened, closing it gives the focus back to its button.
  const wasOpen = useRef(false);
  const editing = typed !== undefined;

  useEffect(() => {
    if (editing) {
      wasOpen.current = true;
      input.current?.select();
    } else if (wasOpen.current) open.current?.focus();
  }, [editing]);

  const unsaved = useCallback(
    () => typed !== undefined && typed.trim() !== (phone ?? ''),
    [typed, phone],
  );

  function close(): void {
    setTyped(undefined);
    setProblem(undefined);
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || typed === undefined) return;
    if (!ownPhoneBody.safeParse({ phone: typed }).success) {
      setProblem('format');
      input.current?.focus();
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      onSaved(await api.put<StaffProfile>(`${apiBase}/staff/me/phone`, { phone: typed }));
      setSaved(true);
      close();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      else {
        setProblem(error instanceof ApiError && error.status === 422 ? 'format' : 'failed');
        input.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <UnsavedChanges unsaved={unsaved} />
      {editing ? (
        <form
          className="staff-phone-form"
          noValidate
          onSubmit={(event) => void save(event)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
        >
          <TextField
            id={`${id}-phone`}
            inputRef={input}
            label={t('staff.phone.label')}
            hint={t('staff.phone.hint')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={30}
            ltr
            value={typed}
            error={
              problem === undefined
                ? undefined
                : t(problem === 'format' ? 'customers.form.errors.phone' : 'staff.form.failed')
            }
            onChange={(value) => {
              setTyped(value);
              setProblem(undefined);
            }}
          />
          <div className="staff-phone-buttons">
            <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
              {busy ? t('customers.form.saving') : t('customers.form.save')}
            </button>
            <button type="button" className="button-secondary" onClick={close}>
              {t('customers.form.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button
          ref={open}
          type="button"
          className="text-link staff-phone-change"
          onClick={() => {
            setSaved(false);
            setTyped(phone ?? '');
          }}
        >
          {phone === null ? t('staff.phone.add') : t('staff.phone.change')}
        </button>
      )}
      <span className="staff-phone-saved" role="status">
        {saved && !editing ? t('staff.phone.saved') : ''}
      </span>
    </>
  );
}

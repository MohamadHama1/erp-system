// The one thing people change in their own work details (SPEC-staff §3): their phone number at work.
import { useTranslation } from 'react-i18next';
import { ownPhoneBody, type StaffProfile } from '../../../shared/staff/profile.ts';
import { TextField } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { InlineEdit, type Saved } from './InlineEdit.tsx';

interface OwnPhoneProps {
  apiBase: string;
  phone: string | null;
  onSaved: (profile: StaffProfile) => void;
  onSessionEnded: () => void;
}

export function OwnPhone({ apiBase, phone, onSaved, onSessionEnded }: OwnPhoneProps) {
  const { t } = useTranslation();

  async function save(typed: string): Promise<Saved> {
    const wrong = { problem: t('customers.form.errors.phone') };
    if (!ownPhoneBody.safeParse({ phone: typed }).success) return wrong;
    try {
      onSaved(await api.put<StaffProfile>(`${apiBase}/staff/me/phone`, { phone: typed }));
      return 'saved';
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionEnded();
        return 'ended';
      }
      if (error instanceof ApiError && error.status === 422) return wrong;
      return { problem: t('staff.form.failed') };
    }
  }

  return (
    <InlineEdit
      value={phone ?? ''}
      openLabel={t(phone === null ? 'staff.phone.add' : 'staff.phone.change')}
      savedText={t('staff.phone.saved')}
      save={save}
    >
      {(field) => (
        <TextField
          {...field}
          label={t('staff.phone.label')}
          hint={t('staff.phone.hint')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={30}
          ltr
        />
      )}
    </InlineEdit>
  );
}

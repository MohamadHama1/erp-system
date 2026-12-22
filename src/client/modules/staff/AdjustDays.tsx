// The days an Owner adds to someone's leave year, or takes off it (SPEC-staff §7, T36), such as saved
// ones. The save names the days it started from, so two Owners can't both add the same ones.
import { useTranslation } from 'react-i18next';
import {
  maxAdjustmentHalfDays,
  yearNumber,
  type AdjustmentChange,
  type PersonBalance,
  type StaffMember,
} from '../../../shared/staff/balance.ts';
import { TextField } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { signedHalfDaysFrom, typedDays, yearText } from './balance-view.ts';
import { daysText } from './draft.ts';
import { InlineEdit, type Saved } from './InlineEdit.tsx';

interface AdjustDaysProps {
  /** The person's address in the API. */
  path: string;
  balance: PersonBalance;
  onChange: (balance: PersonBalance) => void;
  onSessionEnded: () => void;
}

export function AdjustDays({ path, balance, onChange, onSessionEnded }: AdjustDaysProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { adjustment } = balance;
  const year = yearNumber(balance.year);
  const name = yearText(balance.year, language);

  async function save(typed: string): Promise<Saved> {
    const to = signedHalfDaysFrom(typed);
    if (to === undefined) {
      const problem = t('staff.balance.adjust.format', {
        maximum: daysText(maxAdjustmentHalfDays, language),
        example: daysText(5, language),
      });
      return { problem };
    }
    try {
      const body: AdjustmentChange = { year, from: adjustment, to };
      onChange((await api.put<StaffMember>(`${path}/adjustment`, body)).balance);
      return 'saved';
    } catch (error) {
      try {
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
        // Another Owner was first. What was typed stays, and the next save starts from theirs.
        onChange((await api.get<StaffMember>(`${path}?year=${year}`)).balance);
        return { problem: t('staff.balance.adjust.changed') };
      } catch (failure) {
        if (!(failure instanceof ApiError) || failure.status !== 401) {
          return { problem: t('staff.form.failed') };
        }
        onSessionEnded();
        return 'ended';
      }
    }
  }

  return (
    <InlineEdit
      value={typedDays(adjustment, language)}
      openLabel={t('staff.balance.adjust.open')}
      savedText={t('staff.balance.adjust.saved', { year: name })}
      save={save}
    >
      {(field) => (
        <TextField
          {...field}
          label={t('staff.balance.adjust.label', { year: name })}
          hint={t('staff.balance.adjust.hint', {
            more: daysText(6, language),
            less: daysText(-4, language),
          })}
          maxLength={10}
          ltr
        />
      )}
    </InlineEdit>
  );
}

// Says that the times are the company's, when this device's clock shows others (SPEC-calendar §5).
import { useTranslation } from 'react-i18next';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { otherZone } from './calendar-format.ts';

export function ZoneNote({ timeZone, day }: { timeZone: string; day: IsoDate }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const zone = otherZone(timeZone, day, language);
  if (zone === undefined) return null;
  return <p className="form-notice">{t('calendar.zone', { zone })}</p>;
}

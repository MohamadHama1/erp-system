// The public holidays only some towns have, for the company to choose those that apply where it is
// (SPEC-staff §7, T36). Which there are is up to the federal state, and most states have none. The
// names stay in the country's language, like every holiday's (SPEC-jurisdiction §6).
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { GermanState, HolidayId } from '../../../shared/jurisdiction/types.ts';

interface MunicipalDaysProps {
  company: string;
  state: GermanState | null;
  chosen: readonly HolidayId[];
  onChange: (chosen: readonly HolidayId[]) => void;
}

export function MunicipalDays({ company, state, chosen, onChange }: MunicipalDaysProps) {
  const { t } = useTranslation();
  const id = useId();
  const jurisdiction = getJurisdiction('DE');
  const days = jurisdiction.municipalHolidays(state);
  if (days.length === 0) return null;
  return (
    <fieldset className="field field-wide company-municipal" aria-describedby={`${id}-hint`}>
      <legend className="field-label">{t('company.municipal.title')}</legend>
      <p id={`${id}-hint`} className="field-hint">
        {t('company.municipal.hint', { company })}
      </p>
      {days.map((day) => (
        <label key={day.id} className="check">
          <input
            type="checkbox"
            checked={chosen.includes(day.id)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...chosen, day.id]
                  : chosen.filter((other) => other !== day.id),
              )
            }
          />
          <bdi lang={jurisdiction.language}>{day.name}</bdi>
        </label>
      ))}
    </fieldset>
  );
}

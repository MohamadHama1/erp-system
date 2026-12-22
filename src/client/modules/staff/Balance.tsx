// Someone's vacation days in one leave year (SPEC-staff §7, §13, T36), as one line of sums. The
// numbers are the server's. Under it: why a first year gives less, what the year before left, and
// what the country's law says about those days. Nothing carries over by itself: an Owner adds it.
import { TriangleAlert } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { IsoDate, LeaveRules } from '../../../shared/jurisdiction/types.ts';
import { yearNumber, type PersonBalance, type StaffMember } from '../../../shared/staff/balance.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { AdjustDays } from './AdjustDays.tsx';
import { yearText } from './balance-view.ts';
import { daysText } from './draft.ts';
import { LawLink } from './LawLink.tsx';
import { daysOf } from './leave-format.ts';

interface BalanceProps {
  person: StaffMember;
  onSessionEnded: () => void;
}

export function Balance({ person, onSessionEnded }: BalanceProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const id = useId();
  const [balance, setBalance] = useState(person.balance);
  /** The leave year being fetched, by its first day. */
  const [asked, setAsked] = useState<IsoDate | undefined>();
  const [failed, setFailed] = useState(false);
  const requests = useRef(0);
  const path = `/api/c/${encodeURIComponent(workspace)}/staff/${encodeURIComponent(person.id)}`;
  const { year, years } = balance;

  async function show(start: IsoDate | ''): Promise<void> {
    const next = years.find((one) => one.start === start);
    if (next === undefined) return;
    const request = (requests.current += 1);
    setAsked(next.start);
    setFailed(false);
    try {
      const { balance: found } = await api.get<StaffMember>(`${path}?year=${yearNumber(next)}`);
      if (request === requests.current) setBalance(found);
    } catch (error) {
      if (request !== requests.current) return;
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      else setFailed(true);
    } finally {
      if (request === requests.current) setAsked(undefined);
    }
  }

  /** A saved adjustment's balance. Someone who has gone on to another leave year stays there. */
  const adjusted = (next: PersonBalance) =>
    setBalance((shown) => (shown.year.start === next.year.start ? next : shown));

  return (
    <section className="card members-card" aria-labelledby={id}>
      <div className="balance-header">
        <div>
          <h3 id={id} className="members-card-title">
            {t('staff.balance.title')}
          </h3>
          <p className="members-card-intro">
            {daysOf({ firstDay: year.start, lastDay: year.end }, language)}
          </p>
        </div>
        <SelectField<IsoDate>
          id={`${id}-year`}
          label={t('staff.balance.year')}
          value={asked ?? year.start}
          options={years.map((one) => ({ value: one.start, label: yearText(one, language) }))}
          onChange={(start) => void show(start)}
        />
      </div>
      {failed && (
        <p className="form-alert balance-failed" role="alert">
          {t('staff.balance.failed')}
        </p>
      )}
      <Sum balance={balance} busy={asked !== undefined} />
      <Notes person={person} balance={balance} />
      {can(session.role, 'staff:manage') && (
        <div className="balance-adjust">
          <AdjustDays
            key={year.start}
            path={path}
            balance={balance}
            onChange={adjusted}
            onSessionEnded={onSessionEnded}
          />
        </div>
      )}
    </section>
  );
}

/** "25 for the year + 3 added − 9 approved = 19 left", said again when it changes. */
function Sum({ balance, busy }: { balance: PersonBalance; busy: boolean }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { entitled, adjustment, approved, pending, left } = balance;
  const total = (halfDays: number) => ({ total: daysText(halfDays, language) });
  return (
    <div className="balance" role="status" aria-busy={busy}>
      <p className="balance-sum">
        <span>{t('staff.balance.entitled', total(entitled))}</span>{' '}
        {adjustment > 0 && <span>+ {t('staff.balance.added', total(adjustment))}</span>}
        {adjustment < 0 && <span>− {t('staff.balance.takenOff', total(-adjustment))}</span>}{' '}
        <span>− {t('staff.balance.approved', total(approved))}</span>{' '}
        <strong>= {t('staff.balance.left', total(left))}</strong>
      </p>
      {left < 0 && (
        <p className="leave-over">
          <TriangleAlert className="leave-over-icon" aria-hidden="true" />
          {t('staff.balance.over')}
        </p>
      )}
      {pending > 0 && <p>{t('staff.balance.waiting', total(pending))}</p>}
    </div>
  );
}

/** What the sums start from: the first year's share, and what the year before left. */
function Notes({ person, balance }: { person: StaffMember; balance: PersonBalance }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { leave: rules, language: lang } = getJurisdiction(session.workspace.country);
  const { startDate, leaveHalfDays } = person;
  const { year, years, entitled, leftBefore } = balance;
  const yearBefore = years[years.findIndex((one) => one.start === year.start) - 1];
  const startsLater = startDate !== null && startDate > year.end;
  return (
    <div className="balance-notes">
      {startsLater && (
        <p>{t('staff.balance.notStarted', { day: formatDay(startDate, language) })}</p>
      )}
      {!startsLater && startDate !== null && entitled < leaveHalfDays && (
        <p>
          {t('staff.balance.firstYear', {
            day: formatDay(startDate, language),
            total: daysText(entitled, language),
            yearly: daysText(leaveHalfDays, language),
          })}{' '}
          <LawLink source={rules.firstYear.source} lang={lang} />
        </p>
      )}
      {leftBefore !== null && yearBefore !== undefined && (
        <>
          <p>
            {t('staff.balance.before', {
              year: yearText(yearBefore, language),
              total: daysText(leftBefore, language),
            })}
          </p>
          {leftBefore > 0 && (
            <p>
              <CarryOver rule={rules.carryOver} />{' '}
              <LawLink source={rules.carryOver.source} lang={lang} /> {t('staff.balance.byOwner')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function CarryOver({ rule }: { rule: LeaveRules['carryOver'] }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const number = new Intl.NumberFormat(language);
  return rule.rule === 'save-above'
    ? t('staff.balance.saveAbove', {
        days: number.format(rule.days),
        years: number.format(rule.years),
      })
    : t('staff.balance.pressingReasons', { months: number.format(rule.months) });
}

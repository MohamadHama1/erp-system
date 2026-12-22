// The work details form as typed text (SPEC-staff §3, T34), and the body it sends. It's checked with
// the server's own schema and the country's minimum, so a field shows what's wrong before anything
// is sent. Leave is typed in days and sent in half days.
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import {
  belowMinimum,
  mayManage,
  minimumLeaveHalfDays,
  staffProfileBody,
  type StaffProfile,
  type StaffProfileSave,
} from '../../../shared/staff/profile.ts';
import { fieldCodesOf, type FieldCodes } from '../../lib/field-codes.ts';

export interface ProfileDraft {
  position: string;
  phone: string;
  /** YYYY-MM-DD, or empty. */
  startDate: string;
  /** In days, as typed: "25", "27,5" or "27.5". */
  leaveDays: string;
  /** The manager's membership ID, or empty for nobody. */
  managerId: string;
}

/** Leave in days, as the reader writes numbers: 27.5 in English, 27,5 in Swedish. */
export function daysText(halfDays: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(halfDays / 2);
}

const arabicZeros = ['٠', '۰'] as const;

/** Half days from days as typed, in any of the app's languages; undefined when it isn't that. */
export function halfDaysFrom(typed: string): number | undefined {
  let digits = typed.trim();
  for (const zero of arabicZeros) {
    const first = zero.charCodeAt(0);
    digits = digits.replace(new RegExp(`[${zero}-${String.fromCharCode(first + 9)}]`, 'g'), (d) =>
      String(d.charCodeAt(0) - first),
    );
  }
  const match = /^(\d{1,3})(?:[.,٫]([05])0*)?$/.exec(digits);
  if (match === null) return undefined;
  return Number(match[1]) * 2 + (match[2] === '5' ? 1 : 0);
}

export function draftOf(profile: StaffProfile, language: string): ProfileDraft {
  return {
    position: profile.position ?? '',
    phone: profile.phone ?? '',
    startDate: profile.startDate ?? '',
    leaveDays: daysText(profile.leaveHalfDays, language),
    managerId: profile.manager?.id ?? '',
  };
}

export function sameDraft(a: ProfileDraft, b: ProfileDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The body to send, or what's wrong with each field, by the draft's own names. */
export function bodyOf(
  draft: ProfileDraft,
  updatedAt: string | null,
  country: CountryCode,
): { body: StaffProfileSave } | { wrong: FieldCodes } {
  const { leaveDays, startDate, managerId, ...texts } = draft;
  const leaveHalfDays = halfDaysFrom(leaveDays);
  const body: StaffProfileSave = {
    ...texts,
    startDate: startDate === '' ? null : startDate,
    // Something the schema takes, when it's the typed text that's wrong.
    leaveHalfDays: leaveHalfDays ?? minimumLeaveHalfDays(country),
    managerId: managerId === '' ? null : managerId,
    updatedAt,
  };
  const checked = staffProfileBody.safeParse(body);
  const wrong = checked.success ? {} : draftCodes(fieldCodesOf(checked.error));
  if (leaveHalfDays === undefined) wrong.leaveDays = 'format';
  else if (leaveHalfDays < minimumLeaveHalfDays(country)) wrong.leaveDays = belowMinimum;
  return Object.keys(wrong).length > 0 ? { wrong } : { body };
}

/** The server's names for the fields, as the form names them. */
export function draftCodes({ leaveHalfDays, ...codes }: FieldCodes): FieldCodes {
  return leaveHalfDays === undefined ? codes : { ...codes, leaveDays: leaveHalfDays };
}

/** The people who can be this person's manager (§3), in the reader's alphabetical order. */
export function managersFor(
  person: StaffProfile,
  people: readonly StaffProfile[],
  language: string,
): StaffProfile[] {
  return byName(
    people.filter((candidate) => mayManage(candidate, person)),
    language,
  );
}

/** People in the reader's alphabetical order, with the switched-off accounts last. */
export function byName(people: readonly StaffProfile[], language: string): StaffProfile[] {
  const { compare } = new Intl.Collator(language);
  const off = (person: StaffProfile) => Number(person.status === 'disabled');
  return [...people].sort((a, b) => off(a) - off(b) || compare(a.name, b.name));
}

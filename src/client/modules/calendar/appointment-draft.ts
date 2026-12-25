// The appointment form as typed (SPEC-calendar §3, §13, T47), and the body it sends. It's checked with
// the server's own schema, so a field shows what's wrong before anything is sent. What a time comes to,
// such as an hour the clocks skip, is for the server to say (§5).
import {
  appointmentBody,
  type Appointment,
  type AppointmentInput,
  type CalendarPeople,
  type CalendarPerson,
} from '../../../shared/calendar/appointment.ts';
import { dayOf, timeOf } from '../../../shared/calendar/period.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { fieldCodesOf, type FieldCodes } from '../../lib/field-codes.ts';
import type { ChosenCustomer } from '../customers/CustomerPicker.tsx';
import { byName } from './calendar-view.ts';

export interface AppointmentDraft {
  title: string;
  fromDay: string;
  fromTime: string;
  toDay: string;
  toTime: string;
  personIds: readonly string[];
  customer: ChosenCustomer | null;
  /** Typed in the customer field, but nobody chosen yet. */
  typedCustomer: string;
  place: string;
  notes: string;
}

/** Who a new one is for: the person it was asked for, if they can be chosen, or whoever makes it. */
export function whoFor({ people, you }: CalendarPeople, asked: string | null): string {
  return people.find(({ id, active }) => active && id === asked)?.id ?? you;
}

/** A new one for this person: an hour from this time, or in the morning. */
export function newAppointment(
  day: IsoDate,
  personId: string,
  fromTime?: string,
): AppointmentDraft {
  const morning: AppointmentDraft = {
    title: '',
    fromDay: day,
    fromTime: '09:00',
    toDay: day,
    toTime: '10:00',
    personIds: [personId],
    customer: null,
    typedCustomer: '',
    place: '',
    notes: '',
  };
  return fromTime === undefined ? morning : withStart(morning, { fromTime });
}

export function draftOfAppointment(appointment: Appointment): AppointmentDraft {
  return {
    title: appointment.title,
    fromDay: dayOf(appointment.from),
    fromTime: timeOf(appointment.from),
    toDay: dayOf(appointment.to),
    toTime: timeOf(appointment.to),
    personIds: appointment.people.map(({ id }) => id),
    customer: appointment.customer,
    typedCustomer: '',
    place: appointment.place ?? '',
    notes: appointment.notes ?? '',
  };
}

/** Whether two drafts would save the same: people ticked in another order are the same people. */
export function sameAppointment(a: AppointmentDraft, b: AppointmentDraft): boolean {
  const { personIds, customer, ...texts } = a;
  return (
    (Object.keys(texts) as (keyof typeof texts)[]).every((field) => a[field] === b[field]) &&
    customer?.id === b.customer?.id &&
    personIds.length === b.personIds.length &&
    personIds.every((id) => b.personIds.includes(id))
  );
}

const hourMs = 60 * 60_000;

/** A clock time as a number to count with, or NaN while it isn't complete. */
const count = (day: string, time: string) => Date.parse(`${day}T${time}:00.000Z`);

/** Another start keeps how long it lasts, so the end moves along. */
export function withStart(
  draft: AppointmentDraft,
  change: Partial<Pick<AppointmentDraft, 'fromDay' | 'fromTime'>>,
): AppointmentDraft {
  const next = { ...draft, ...change };
  const from = count(next.fromDay, next.fromTime);
  if (Number.isNaN(from)) return next;
  const to = count(draft.toDay, draft.toTime);
  const length = to - count(draft.fromDay, draft.fromTime);
  // A start that was incomplete until now has no length to keep: only an end before it moves.
  if (!(length > 0) && to > from) return next;
  const [toDay = '', rest = ''] = new Date(from + (length > 0 ? length : hourMs))
    .toISOString()
    .split('T');
  return { ...next, toDay, toTime: rest.slice(0, 5) };
}

export function bodyOfAppointment(
  draft: AppointmentDraft,
  despiteConflicts: boolean,
): AppointmentInput {
  return {
    title: draft.title,
    from: `${draft.fromDay}T${draft.fromTime}`,
    to: `${draft.toDay}T${draft.toTime}`,
    personIds: [...draft.personIds],
    customerId: draft.customer?.id ?? null,
    place: draft.place,
    notes: draft.notes,
    despiteConflicts,
  };
}

/** The form's own fields: the day and the time of `from` and `to` each have one. */
export type FormField =
  Exclude<keyof AppointmentDraft, 'customer' | 'typedCustomer'> | 'customerId';
export type FormCodes = Partial<Record<FormField, string>>;

/** What's wrong with the times is about a day or about a time. */
const aboutTheDay = new Set(['too_early', 'too_late', 'too_long']);

/** Which field each code belongs under. Undefined when one belongs under none of them. */
export function formCodesOf(codes: FieldCodes, draft: AppointmentDraft): FormCodes | undefined {
  const shown: FormCodes = {};
  for (const [field, code] of Object.entries(codes)) {
    if (field === 'from' || field === 'to') {
      const isDay = draft[`${field}Day`] === '' || aboutTheDay.has(code ?? '');
      shown[`${field}${isDay ? 'Day' : 'Time'}`] = code;
    } else if (
      field === 'title' ||
      field === 'personIds' ||
      field === 'customerId' ||
      field === 'place' ||
      field === 'notes'
    ) {
      shown[field] = code;
    } else return undefined;
  }
  return shown;
}

/** Checks the form as the server will: the field codes, or none when it's fine. */
export function checkAppointment(draft: AppointmentDraft): FieldCodes | undefined {
  const result = appointmentBody.safeParse(bodyOfAppointment(draft, false));
  const codes = {
    ...(result.success ? {} : fieldCodesOf(result.error)),
    // Saving would drop what was typed without a word.
    ...(draft.customer === null && draft.typedCustomer.trim() !== ''
      ? { customerId: 'typed' }
      : {}),
  };
  return Object.keys(codes).length === 0 ? undefined : codes;
}

/** Whom the form offers, by name: everyone active, and those on it who were switched off since. */
export function peopleChoices(
  people: readonly CalendarPerson[],
  on: readonly CalendarPerson[],
  language: string,
): CalendarPerson[] {
  const active = people.filter((person) => person.active);
  const known = new Set(active.map(({ id }) => id));
  return byName([...active, ...on.filter(({ id }) => !known.has(id))], language);
}

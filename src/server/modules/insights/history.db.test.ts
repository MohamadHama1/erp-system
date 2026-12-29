// A customer's history against the test database (SPEC-insights §6, §12, §13, T55): what each role's
// answer has and hasn't, from quotes, invoices, appointments and notes made through the app's own
// routes; and the timeline page by page, with nothing twice and nothing missing. The cross-company half
// is tests/tenancy.db.test.ts too. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import {
  createSalesApp,
  german,
  line,
  now,
  refusal,
  swedish,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { AppointmentInput } from '../../../shared/calendar/appointment.ts';
import { dayIn } from '../../../shared/days.ts';
import type { CustomerHistory, HistoryEntry } from '../../../shared/insights/history.ts';
import type { Invoice, InvoiceInput, InvoiceReview } from '../../../shared/sales/invoice.ts';
import type { Quote, QuoteInput } from '../../../shared/sales/quote.ts';
import {
  appointmentPeople,
  appointments,
  customerNotes,
  invoices,
  memberships,
  notifications,
  quotes,
  securityEvents,
  sessions,
} from '../../db/schema/index.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;
let member: Record<Who, string>;

const request: SalesApp['request'] = (...args) => app.request(...args);
async function ok<T>(asked: ReturnType<SalesApp['request']>): Promise<T> {
  const res = await asked;
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json<T>();
}
const pathOf = (id: string, before?: string) =>
  `/customers/${id}/history${before === undefined ? '' : `?before=${before}`}`;
const history = (who: Who = 'astrid', id = lindholm, before?: string) =>
  ok<CustomerHistory>(request('GET', pathOf(id, before), who));
/** What each entry is, with what it's called. */
const named = ({ entries }: Pick<CustomerHistory, 'entries'>) =>
  entries.map((one) => {
    if (one.kind === 'note') return `note ${one.text}`;
    return `${one.kind} ${one.kind === 'appointment' ? one.title : one.number}`;
  });
/** Moves the clock, in UTC: Stockholm is one hour ahead in January. */
const on = (moment: string) => app.setClock(Date.parse(`${moment}:00.000Z`));

const content = { reference: null, text: null, language: 'sv' as const, lines: [line()] };
const quote = (over: Partial<QuoteInput> = {}) =>
  ok<Quote>(
    request('POST', '/quotes', 'johan', {
      ...content,
      customerId: lindholm,
      validUntil: '2027-02-12',
      ...over,
    }),
  );
/** A quote that has gone out: 7.5 hours at 850 kr, and VAT, so 7,968.75 kr. */
async function sent(over: Partial<QuoteInput> = {}): Promise<Quote> {
  const { id, updatedAt } = await quote(over);
  return ok(request('POST', `/quotes/${id}/send`, 'johan', { updatedAt, total }));
}
const answered = ({ id }: Quote, to: 'accepted' | 'rejected') =>
  ok<Quote>(request('POST', `/quotes/${id}/answer`, 'johan', { from: 'sent', to }));
const invoice = (over: Partial<InvoiceInput> = {}) =>
  ok<Invoice>(
    request('POST', '/invoices', 'johan', {
      ...content,
      customerId: lindholm,
      supplyFrom: '2027-01-04',
      supplyTo: '2027-01-04',
      paymentTermsDays: 30,
      ...over,
    }),
  );
async function issue({ id, updatedAt }: Invoice): Promise<Invoice> {
  const { printed, confirm } = await ok<InvoiceReview>(
    request('GET', `/invoices/${id}/review`, 'johan'),
  );
  return ok(
    request('POST', `/invoices/${id}/issue`, 'johan', { updatedAt, printed, confirmed: confirm }),
  );
}
const issued = async (over: Partial<InvoiceInput> = {}) => issue(await invoice(over));
const pay = ({ id, updatedAt }: Invoice, paidOn: string) =>
  ok<Invoice>(request('POST', `/invoices/${id}/payment`, 'johan', { paidOn, updatedAt }));
async function cancelled({ id, updatedAt }: Invoice): Promise<Invoice> {
  await t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
  return ok(request('POST', `/invoices/${id}/cancel`, 'astrid', { updatedAt }));
}
const total = 796_875;

const note = (body: string, who: Who = 'layla', id = lindholm) =>
  ok<{ id: string }>(request('POST', `/customers/${id}/notes`, who, { body }));
const appointment = (
  title: string,
  [from, to]: readonly [string, string],
  people: readonly Who[] = ['layla'],
  over: Partial<AppointmentInput> = {},
) =>
  ok<{ id: string }>(
    request('POST', '/appointments', 'astrid', {
      title,
      from,
      to,
      personIds: people.map((who) => member[who]),
      customerId: lindholm,
      place: 'Kajgatan 4',
      notes: 'Bring the ladder',
      despiteConflicts: true,
      ...over,
    }),
  );

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
  const rows = await t.db.select().from(memberships);
  member = Object.fromEntries(
    Object.entries(app.people).map(([who, { id }]) => [
      who,
      rows.find(({ userId }) => userId === id)?.id ?? '',
    ]),
  ) as typeof member;
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(appointments);
  ({ lindholm, hansen } = await app.startOver());
  await t.db.delete(notifications);
});

/** A bit of everything: from a first note in December to a visit next week. */
async function aStory() {
  await on('2026-12-01T08:30');
  const first = await note('Wants a new terrace.\nCall before ten.');
  await on('2027-01-04T09:00');
  const offer = await answered(await sent(), 'accepted');
  await on('2027-01-04T09:01');
  const bill = await issued();
  await on('2027-01-11T09:00');
  await pay(bill, '2027-01-11');
  const visit = await appointment(
    'Measure',
    ['2027-01-04T07:30', '2027-01-04T08:15'],
    ['layla', 'johan'],
  );
  const next = await appointment('Second coat', ['2027-01-20T08:00', '2027-01-20T12:00']);
  await app.setClock(now);
  return { first, offer, bill, visit, next };
}

describe('what a role gets (ADM-1)', () => {
  it('is everything for Owners and Managers, the newest first', async () => {
    const { first, offer, bill, visit, next } = await aStory();
    const answer = {
      timeZone: 'Europe/Stockholm',
      comingUp: {
        total: 1,
        items: [
          {
            kind: 'appointment',
            id: next.id,
            from: '2027-01-20T08:00',
            to: '2027-01-20T12:00',
            title: 'Second coat',
            people: ['Layla Haddad'],
          },
        ],
      },
      entries: [
        {
          kind: 'appointment',
          id: visit.id,
          from: '2027-01-04T07:30',
          to: '2027-01-04T08:15',
          title: 'Measure',
          people: expect.arrayContaining(['Johan Ek', 'Layla Haddad']) as unknown,
        },
        {
          kind: 'invoice',
          id: bill.id,
          day: '2027-01-04',
          number: 'F-2027-0001',
          status: 'paid',
          paidOn: '2027-01-11',
          total,
        },
        {
          kind: 'quote',
          id: offer.id,
          day: '2027-01-04',
          number: 'O-2027-0001',
          status: 'accepted',
          total,
        },
        {
          kind: 'note',
          id: first.id,
          at: '2026-12-01T09:30',
          text: 'Wants a new terrace. Call before ten.',
          author: 'Layla Haddad',
        },
      ],
      next: null,
    };
    expect(await history('astrid')).toEqual(answer);
    expect(await history('johan')).toEqual(answer);
  });

  it('is the same for an Employee with and without quotes and invoices', async () => {
    await note('Prefers mornings');
    await appointment('Measure', ['2027-01-12T10:00', '2027-01-12T11:00']);
    const before = await request('GET', pathOf(lindholm), 'layla');
    expect(named(before.json())).toEqual(['note Prefers mornings', 'appointment Measure']);

    await sent();
    // More than a page of them, so there'd be a "more" too if they counted.
    await pay(await issued(), '2027-01-13');
    const [row] = await t.db.select().from(invoices);
    if (row === undefined) throw new Error('no invoice');
    await t.db.insert(invoices).values(
      Array.from({ length: 25 }, (_, i) => ({
        ...row,
        id: randomUUID(),
        number: `X-${i}`,
        pdfFile: null,
        pdfSha256: null,
      })),
    );
    expect((await history('astrid')).next).not.toBeNull();
    expect((await request('GET', pathOf(lindholm), 'layla')).body).toBe(before.body);
  });

  it('is nothing without a session, and nothing but the customer and a page mark goes in', async () => {
    const path = `/api/c/${swedish}${pathOf(lindholm)}`;
    expect((await t.request('GET', path, { cookies: [] })).statusCode).toBe(401);
    for (const query of [
      '?role=owner',
      '?before=',
      '?before=2027-01-13',
      `?before=2027-02-30.day.0.${lindholm}`,
      `?before=${Date.now()}.${lindholm}`,
      `?before=2027-01-13.time.0.${lindholm}&before=2027-01-13.time.0.${lindholm}`,
    ]) {
      const res = await request('GET', `${pathOf(lindholm)}${query}`, 'layla');
      expect(refusal(res), query).toEqual([422, 'VALIDATION_FAILED']);
    }
    expect(refusal(await request('GET', pathOf('not-an-id'), 'layla'))[0]).toBe(422);
  });

  it('is kept by nobody, and leaves no name, title or amount in any log (LOG-2)', async () => {
    await aStory();
    const res = await request('GET', pathOf(lindholm), 'astrid');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatch(/Measure.*796875.*Wants a new terrace.*Layla Haddad.*Second coat/);
    const kept = t.logText() + JSON.stringify(await t.db.select().from(securityEvents));
    expect(kept).toContain('/history');
    expect(kept).not.toMatch(/Second coat|Measure|796875|terrace|Layla|Lindholm|Kajgatan|ladder/);
  });
});

describe('what’s in it', () => {
  it('is where quotes and invoices stand now, and no draft', async () => {
    await on('2027-01-04T09:00');
    await quote();
    await invoice();
    await sent({ validUntil: '2027-01-10' });
    await answered(await sent(), 'rejected');
    await sent();
    const paid = await pay(await issued(), '2027-01-04');
    await issued({ paymentTermsDays: 5 });
    await issued();
    const never = await issued();
    await on('2027-01-05T09:00');
    await cancelled(never);
    const back = await cancelled(paid);
    await app.setClock(now);

    const stands = async () =>
      (await history()).entries.map((one) => {
        if (one.kind === 'note' || one.kind === 'appointment') throw new Error(one.kind);
        return [
          one.number,
          one.kind,
          one.status,
          ...(one.kind === 'cancellation' ? [one.cancels, one.total] : []),
        ];
      });
    const others = [
      ['F-2027-0004', 'invoice', 'cancelled'],
      ['F-2027-0003', 'invoice', 'open'],
      ['F-2027-0002', 'invoice', 'overdue'],
      ['F-2027-0001', 'invoice', 'cancelled'],
      ['O-2027-0003', 'quote', 'sent'],
      ['O-2027-0002', 'quote', 'rejected'],
      ['O-2027-0001', 'quote', 'expired'],
    ];
    const first = ['F-2027-0005', 'cancellation', 'cancellation', 'F-2027-0004', -total];
    const inAnyOrder = (rows: unknown[][]) => rows.map((row) => row.join(' ')).sort();
    expect(inAnyOrder(await stands())).toEqual(
      inAnyOrder([
        ['F-2027-0006', 'cancellation', 'to-repay', 'F-2027-0001', -total],
        first,
        ...others,
      ]),
    );
    await pay(back, '2027-01-12');
    expect(inAnyOrder(await stands())).toEqual(
      inAnyOrder([
        ['F-2027-0006', 'cancellation', 'cancellation', 'F-2027-0001', -total],
        first,
        ...others,
      ]),
    );
  });

  it('says the day it was paid only while it stands as paid', async () => {
    const bill = await pay(await issued(), '2027-01-13');
    const paidOn = async () =>
      (await history()).entries.flatMap((one) => (one.kind === 'invoice' ? [one.paidOn] : []));
    expect(await paidOn()).toEqual(['2027-01-13']);
    await cancelled(bill);
    expect(await paidOn()).toEqual([null]);
  });

  it('has a quote, its invoice and the cancellation of one day in the order they were made', async () => {
    const step = (minutes: number) => app.setClock(now + minutes * 60_000);
    const offer = await answered(await sent(), 'accepted');
    await step(1);
    const draft = await ok<Invoice>(request('POST', `/quotes/${offer.id}/invoice`, 'johan'));
    const saved = await ok<Invoice>(
      request('PUT', `/invoices/${draft.id}`, 'johan', {
        ...content,
        customerId: lindholm,
        supplyFrom: '2027-01-04',
        supplyTo: '2027-01-04',
        paymentTermsDays: 30,
        updatedAt: draft.updatedAt,
      }),
    );
    const bill = await issue(saved);
    await step(2);
    await cancelled(bill);
    await step(3);
    await note('They changed their mind');
    expect(named(await history())).toEqual([
      'note They changed their mind',
      'cancellation F-2027-0002',
      'invoice F-2027-0001',
      'quote O-2027-0001',
    ]);
  });

  it('is by the day at the company, on both sides of midnight', async () => {
    await on('2027-01-12T22:59'); // 23:59 on the 12th
    await note('Late on the 12th');
    await on('2027-01-12T23:00'); // midnight, so the 13th
    await note('First on the 13th');
    await app.setClock(now);
    await issued();
    const { entries } = await history();
    expect(named({ entries })).toEqual([
      'note First on the 13th',
      'invoice F-2027-0001',
      'note Late on the 12th',
    ]);
    expect(entries.flatMap((one) => (one.kind === 'note' ? [one.at] : []))).toEqual([
      '2027-01-13T00:00',
      '2027-01-12T23:59',
    ]);
  });

  it('is the beginning of a long note, on one line', async () => {
    await note(`Two coats.\n${'and a third '.repeat(100)}`);
    const [entry] = (await history()).entries;
    expect(entry).toMatchObject({ kind: 'note' });
    const { text } = entry as Extract<HistoryEntry, { kind: 'note' }>;
    expect(text).toMatch(/^Two coats\. and a third .*…$/);
    expect(text.length).toBeLessThanOrEqual(201);
  });

  it('is text as it was typed, whatever it looks like (INP-2)', async () => {
    const typed = '<img src=x onerror=alert(1)>';
    await note(typed);
    await appointment(typed, ['2027-01-12T10:00', '2027-01-12T11:00']);
    expect(named(await history())).toEqual([`note ${typed}`, `appointment ${typed}`]);
  });

  it('has nobody’s name once they were deleted', async () => {
    const person = await t.addPerson('Sara Holm', 'sara@nordvik-lund.example');
    const id = await t.addMember(app.companyIds[swedish], person.id, 'employee');
    const visit = await appointment('Measure', ['2027-01-12T10:00', '2027-01-12T11:00']);
    await t.db.insert(appointmentPeople).values({
      id: randomUUID(),
      companyId: app.companyIds[swedish],
      appointmentId: visit.id,
      userId: person.id,
    });
    const { id: noteId } = await note('Prefers mornings');
    await t.db
      .update(customerNotes)
      .set({ authorUserId: person.id })
      .where(eq(customerNotes.id, noteId));
    const who = async () =>
      (await history('layla')).entries.map((one) => {
        if (one.kind === 'note') return one.author;
        return one.kind === 'appointment' ? one.people.toSorted() : one.kind;
      });
    expect(await who()).toEqual(['Sara Holm', ['Layla Haddad', 'Sara Holm']]);
    await t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
    await ok(
      request('POST', `/privacy/members/${id}/erase`, 'astrid', {
        email: 'sara@nordvik-lund.example',
      }),
    );
    expect(await who()).toEqual([null, ['Layla Haddad']]);
  });

  it('is only this customer’s', async () => {
    const other = await app.addCustomer(swedish, 'Another AB', {
      street: 'Storgatan 1',
      postalCode: '222 22',
      city: 'Lund',
    });
    await note('About the other one', 'layla', other);
    await sent({ customerId: other });
    await issued({ customerId: other });
    await appointment('Theirs', ['2027-01-12T10:00', '2027-01-12T11:00'], ['layla'], {
      customerId: other,
    });
    await appointment('Nobody’s', ['2027-01-12T10:00', '2027-01-12T11:00'], ['layla'], {
      customerId: null,
    });
    expect(await history()).toEqual({
      timeZone: 'Europe/Stockholm',
      comingUp: { total: 0, items: [] },
      entries: [],
      next: null,
    });
    expect((await history('astrid', other)).entries).toHaveLength(4);
  });

  it('is there for an archived customer, and not for one who is gone or somebody else’s', async () => {
    await note('Prefers mornings');
    await ok(request('POST', `/customers/${lindholm}/status`, 'astrid', { status: 'archived' }));
    expect(named(await history('layla'))).toEqual(['note Prefers mornings']);

    for (const id of [hansen, randomUUID()]) {
      expect(refusal(await request('GET', pathOf(id), 'astrid'))).toEqual([404, 'NOT_FOUND']);
    }
    const across = await t.request('GET', `/api/c/${german}${pathOf(hansen)}`, {
      cookies: [app.session.astrid],
    });
    expect(across.statusCode).toBe(401);
    await t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
    await ok(
      request('POST', `/privacy/customers/${lindholm}/erase`, 'astrid', {
        name: 'Lindholm Bygg AB',
      }),
    );
    expect(refusal(await request('GET', pathOf(lindholm), 'astrid'))).toEqual([404, 'NOT_FOUND']);
  });
});

describe('what’s coming up', () => {
  it('is what hasn’t started, the next one first, at most ten and how many there are', async () => {
    await appointment('Starts now', ['2027-01-13T10:00', '2027-01-13T11:00']);
    await appointment('In a minute', ['2027-01-13T10:01', '2027-01-13T11:00']);
    for (let i = 12; i > 1; i -= 1) {
      const date = `2027-01-${String(13 + i)}`;
      await appointment(`Visit ${i}`, [`${date}T08:00`, `${date}T09:00`]);
    }
    const { comingUp, entries } = await history('layla');
    expect(named({ entries })).toEqual(['appointment Starts now']);
    expect(comingUp?.total).toBe(12);
    expect(comingUp?.items.map(({ title }) => title)).toEqual([
      'In a minute',
      ...Array.from({ length: 9 }, (_, i) => `Visit ${i + 2}`),
    ]);
  });
});

describe('page by page', () => {
  /** 100 entries over a week, many at the same moment, each with the key it should be sorted by. */
  async function makeMany(): Promise<{ id: string; key: string; hidden: boolean }[]> {
    const offer = await sent();
    const bill = await issued();
    const [quoteRow] = await t.db.select().from(quotes).where(eq(quotes.id, offer.id));
    const [invoiceRow] = await t.db.select().from(invoices).where(eq(invoices.id, bill.id));
    if (quoteRow === undefined || invoiceRow === undefined) throw new Error('nothing was made');
    await t.db.delete(invoices);
    await t.db.delete(quotes);
    const hour = 3_600_000;
    const companyId = app.companyIds[swedish];
    const made: { id: string; key: string; hidden: boolean }[] = [];
    const add = (id: string, day: string, timed: boolean, at: number) =>
      made.push({
        id,
        key: [day, timed ? 1 : 0, String(at).padStart(15, '0'), id].join('|'),
        hidden: !timed,
      });
    for (let i = 0; i < 25; i += 1) {
      const ids = [0, 1, 2, 3].map(() => randomUUID()) as [string, string, string, string];
      // Steps of six hours, every other one twice, and the documents' drafts too.
      const at = new Date(now - Math.floor(i / 2) * 6 * hour);
      const datedOn = dayIn('Europe/Stockholm', at);
      const stamps = { createdAt: at, updatedAt: at };
      const own = { companyId, customerId: lindholm };
      await t.db
        .insert(customerNotes)
        .values({ id: ids[0], ...own, body: `Note ${i}`, createdAt: at });
      add(ids[0], datedOn, true, at.getTime());
      await t.db.insert(appointments).values({
        id: ids[1],
        ...own,
        ...stamps,
        title: `Visit ${i}`,
        startsAt: at,
        endsAt: new Date(at.getTime() + hour),
      });
      add(ids[1], datedOn, true, at.getTime());
      const file = { pdfFile: null, pdfSha256: null };
      await t.db
        .insert(quotes)
        .values({ ...quoteRow, ...stamps, ...file, id: ids[2], number: `Q-${i}`, datedOn });
      add(ids[2], datedOn, false, at.getTime());
      await t.db
        .insert(invoices)
        .values({ ...invoiceRow, ...stamps, ...file, id: ids[3], number: `I-${i}`, datedOn });
      add(ids[3], datedOn, false, at.getTime());
    }
    return made.sort((a, b) => (a.key < b.key ? 1 : -1));
  }

  /** Every page, with `between` done before each next one. */
  async function pages(who: Who, between: () => Promise<unknown> = () => Promise.resolve()) {
    const all: CustomerHistory[] = [await history(who)];
    for (let next = all[0]?.next ?? null; next !== null; next = all.at(-1)?.next ?? null) {
      if (all.length > 20) throw new Error('It never ends');
      await between();
      all.push(await history(who, lindholm, next));
    }
    return all;
  }
  const idsOf = (all: readonly CustomerHistory[]) =>
    all.flatMap(({ entries }) => entries.map(({ id }) => id));

  it('has everything once, 20 at a time, also at the same moment', async () => {
    const made = await makeMany();
    const all = await pages('astrid');
    expect(idsOf(all)).toEqual(made.map(({ id }) => id));
    expect(all.map(({ entries }) => entries.length)).toEqual([20, 20, 20, 20, 20]);
    expect(all.map((one) => 'comingUp' in one)).toEqual([true, false, false, false, false]);

    const theirs = await pages('layla');
    expect(idsOf(theirs)).toEqual(made.flatMap(({ id, hidden }) => (hidden ? [] : [id])));
    expect(theirs.map(({ entries }) => entries.length)).toEqual([20, 20, 10]);
  });

  it('has everything once when something is added in between', async () => {
    const made = await makeMany();
    let minutes = 0;
    const all = await pages('johan', async () => {
      minutes += 1;
      await app.setClock(now + minutes * 60_000);
      await note('Just now');
      await issued();
    });
    expect(idsOf(all)).toEqual(made.map(({ id }) => id));
  });

  it('goes on when the last one shown is deleted in between', async () => {
    const made = (await makeMany()).filter(({ hidden }) => !hidden);
    const first = await history('layla');
    const last = first.entries.at(-1);
    if (last === undefined || first.next === null) throw new Error('one page only');
    await t.db.delete(customerNotes).where(eq(customerNotes.id, last.id));
    await t.db.delete(appointments).where(eq(appointments.id, last.id));
    const second = await history('layla', lindholm, first.next);
    expect(idsOf([second])).toEqual(made.slice(20, 40).map(({ id }) => id));
  });

  it('gives an Employee nothing hidden for a mark that names a quote or an invoice', async () => {
    const made = await makeMany();
    const { next } = await history('astrid');
    if (next === null) throw new Error('one page only');
    const document = made.find(({ hidden }, i) => hidden && i > 20);
    const [day, , at] = document?.key.split('|') ?? [];
    for (const mark of [next, `${day}.day.${Number(at)}.${document?.id}`]) {
      const { entries } = await history('layla', lindholm, mark);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.filter(({ kind }) => kind !== 'note' && kind !== 'appointment')).toEqual([]);
    }
  });
});

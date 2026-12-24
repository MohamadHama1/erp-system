// Every type's text in the four languages, "no longer available", the badge and the relative time
// (SPEC-notifications §8, §10).
import { createInstance, type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  notificationTypes,
  type NotificationItem,
  type NotificationType,
} from '../../../shared/notifications/types.ts';
import ar from '../../i18n/ar.json';
import de from '../../i18n/de.json';
import en from '../../i18n/en.json';
import sv from '../../i18n/sv.json';
import { badgeText, notificationText, timeAgo } from './format.ts';

const languages = { en, sv, de, ar };
const translators = {} as Record<keyof typeof languages, TFunction>;

beforeAll(async () => {
  for (const [language, messages] of Object.entries(languages)) {
    const i18n = createInstance();
    await i18n.init({
      resources: { [language]: { translation: messages } },
      lng: language,
      interpolation: { escapeValue: false },
    });
    translators[language as keyof typeof languages] = i18n.t;
  }
});

const item = (type: NotificationType, params: Record<string, string>): NotificationItem => ({
  id: '4f6c2a7e-1b0d-4c55-9a3e-2d8f7b6e5c41',
  type,
  params,
  count: 1,
  actor: { name: 'Oskar Nyberg' },
  subject: { label: 'Oskar Nyberg', path: '/settings/members' },
  at: '2026-12-21T08:00:00.000Z',
  read: false,
});

/** One example of each type, for every value its params can take that changes the text. */
const examples: Record<NotificationType, NotificationItem[]> = {
  'member.joined': ['owner', 'manager', 'employee'].map((role) => item('member.joined', { role })),
  'leave.sent': [item('leave.sent', {})],
  'leave.approved': [item('leave.approved', {})],
  'leave.rejected': [item('leave.rejected', {})],
  'leave.cancelled': ['yours', 'theirs'].map((whose) => item('leave.cancelled', { whose })),
  'task.assigned': [
    { ...item('task.assigned', {}), subject: { label: 'Fix the boiler', path: '/tasks/1' } },
  ],
  'task.commented': [1, 2].map((count) => ({
    ...item('task.commented', {}),
    count,
    subject: { label: 'Fix the boiler', path: '/tasks/1' },
  })),
  'invoice.overdue': [
    {
      ...item('invoice.overdue', {}),
      actor: null,
      subject: { label: 'F-2027-0047', path: '/invoices/1' },
    },
  ],
};
/** About the reader's own leave, or from the app itself, so there's no one to name. */
const withoutAName = [
  ...examples['invoice.overdue'],
  ...examples['leave.approved'],
  ...examples['leave.rejected'],
  ...examples['leave.cancelled'].slice(0, 1),
];

describe('notificationText', () => {
  it('has examples for every registered type', () => {
    expect(Object.keys(examples).sort()).toEqual(Object.keys(notificationTypes).sort());
  });

  it.each(Object.keys(languages))(
    'says every type in %s, with the label and no key left',
    (language) => {
      const t = translators[language as keyof typeof languages];
      const all = Object.values(examples).flat();
      const texts = all.map((example) => notificationText(example, t));
      for (const [index, text] of texts.entries()) {
        const example = all[index];
        const named = example !== undefined && !withoutAName.includes(example);
        expect(text.includes('Oskar Nyberg'), text).toBe(named);
        expect(text).not.toMatch(/notifications\.|\{\{|undefined/);
      }
      // Each role reads differently.
      expect(new Set(texts).size).toBe(texts.length);
    },
  );

  it('reads as English expects', () => {
    expect(notificationText(item('member.joined', { role: 'employee' }), translators.en)).toBe(
      'Oskar Nyberg joined as Employee',
    );
  });

  it('says who gave the task and which, or “a former member” once they’re deleted', () => {
    const given: NotificationItem = {
      ...item('task.assigned', {}),
      subject: { label: 'Fix the boiler', path: '/tasks/1' },
    };
    expect(notificationText(given, translators.en)).toBe(
      'Oskar Nyberg gave you a task: Fix the boiler',
    );
    for (const [language, text] of [
      ['en', 'A former member gave you a task: Fix the boiler'],
      ['sv', 'En tidigare medlem gav dig en uppgift: Fix the boiler'],
      ['de', 'Ein ehemaliges Mitglied hat Ihnen eine Aufgabe gegeben: Fix the boiler'],
    ] as const) {
      const byNobody = { ...given, actor: { name: null } };
      expect(notificationText(byNobody, translators[language])).toBe(text);
    }
  });

  it('names an overdue invoice by its number (SPEC-sales §12)', () => {
    const [overdue] = examples['invoice.overdue'];
    if (overdue === undefined) throw new Error('no example');
    expect(notificationText(overdue, translators.en)).toBe('F-2027-0047 is overdue');
    for (const t of Object.values(translators)) {
      expect(notificationText(overdue, t)).toContain('F-2027-0047');
    }
  });

  it('says who commented on which task, and of several who wrote last', () => {
    const [one, several] = examples['task.commented'];
    if (one === undefined || several === undefined) throw new Error('no examples');
    for (const [language, single, many] of [
      [
        'en',
        'Oskar Nyberg commented on Fix the boiler',
        'New comments on Fix the boiler, the latest from Oskar Nyberg',
      ],
      [
        'sv',
        'Oskar Nyberg kommenterade Fix the boiler',
        'Nya kommentarer till Fix the boiler, senast från Oskar Nyberg',
      ],
      [
        'de',
        'Oskar Nyberg hat Fix the boiler kommentiert',
        'Neue Kommentare zu Fix the boiler, zuletzt von Oskar Nyberg',
      ],
    ] as const) {
      expect(notificationText(one, translators[language])).toBe(single);
      expect(notificationText(several, translators[language])).toBe(many);
      expect(notificationText({ ...several, count: 10 }, translators[language])).toBe(many);
    }
    // Ten from one person isn't “and 9 others”, and a deleted one still has a name to go by.
    expect(notificationText({ ...one, actor: { name: null } }, translators.en)).toBe(
      'A former member commented on Fix the boiler',
    );
  });

  it('says only “no longer available” for an item that’s gone', () => {
    const gone: NotificationItem = { ...item('member.joined', {}), subject: 'gone', actor: null };
    expect(notificationText(gone, translators.en)).toBe('This item is no longer available');
    expect(notificationText(gone, translators.ar)).toBe('هذا العنصر لم يعد متاحًا');
  });

  it('keeps a label with markup as plain text (INP-2)', () => {
    const label = '<img src=x onerror=alert(1)>';
    const text = notificationText(
      { ...item('member.joined', { role: 'owner' }), subject: { label, path: '/' } },
      translators.en,
    );
    expect(text).toBe(`${label} joined as Owner`);
  });
});

describe('badgeText', () => {
  it.each([
    [0, null],
    [1, '1'],
    [99, '99'],
    [100, '99+'],
    [4000, '99+'],
  ])('shows %i as %s', (unread, shown) => {
    expect(badgeText(unread)).toBe(shown);
  });
});

describe('timeAgo', () => {
  const now = Date.parse('2026-12-21T12:00:00.000Z');
  const before = (ms: number) => new Date(now - ms).toISOString();

  it.each([
    [10_000, 'now'],
    [5 * 60_000, '5 min. ago'],
    [3 * 3_600_000, '3 hr. ago'],
    [26 * 3_600_000, 'yesterday'],
    [12 * 86_400_000, '12 days ago'],
  ])('says %i ms ago as “%s” in English', (ms, text) => {
    expect(timeAgo(before(ms), now, 'en')).toBe(text);
  });

  it('speaks the person’s language', () => {
    expect(timeAgo(before(5 * 60_000), now, 'sv')).toMatch(/5 min/);
    expect(timeAgo(before(5 * 60_000), now, 'de')).toMatch(/5 Min/);
    expect(timeAgo(before(5 * 60_000), now, 'ar')).not.toMatch(/ago/);
  });

  it('says “now” for a time a little ahead, as a clock running behind gives', () => {
    expect(timeAgo(new Date(now + 5_000).toISOString(), now, 'en')).toBe('now');
  });
});

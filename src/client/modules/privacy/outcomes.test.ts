import { describe, expect, it } from 'vitest';
import type { Outcome } from '../../../shared/privacy/api.ts';
import { formatDay, groupOutcomes } from './outcomes.ts';

describe('the deletion page’s outcomes', () => {
  it('groups them as deleted, anonymised and kept, in table order, leaving out empty ones', () => {
    const outcomes: Outcome[] = [
      { table: 'notifications', action: 'deleted', rows: 3 },
      { table: 'notifications', action: 'anonymised', rows: 1 },
      { table: 'sessions', action: 'deleted', rows: 2 },
      { table: 'users', action: 'deleted', rows: 1 },
      { table: 'known_devices', action: 'deleted', rows: 0 },
      {
        table: 'security_events',
        action: 'kept',
        rows: 12,
        until: '2027-03-21',
        why: 'security-log',
      },
    ];
    expect(groupOutcomes(outcomes)).toEqual({
      deleted: [
        { table: 'users', rows: 1 },
        { table: 'sessions', rows: 2 },
        { table: 'notifications', rows: 3 },
      ],
      anonymised: [{ table: 'notifications', rows: 1 }],
      kept: [{ table: 'security_events', rows: 12, until: '2027-03-21', why: 'security-log' }],
    });
  });

  it('writes the day it ends as the reader writes dates, on the same day everywhere', () => {
    expect(formatDay('2027-03-21', 'en')).toBe('March 21, 2027');
    expect(formatDay('2027-03-21', 'sv')).toBe('21 mars 2027');
    expect(formatDay('2027-03-21', 'de')).toBe('21. März 2027');
    expect(formatDay('not a day', 'en')).toBe('not a day');
  });
});

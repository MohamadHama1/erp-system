// When someone is away, without anything that hints at why (SPEC-staff §6, T35).
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { mergeAbsences, type Absence } from './absences.ts';

const away = (
  userId: string,
  firstDay: IsoDate,
  lastDay: IsoDate,
  parts: Partial<Pick<Absence, 'firstPart' | 'lastPart'>> = {},
): Absence => ({
  userId,
  firstDay,
  firstPart: 'morning',
  lastDay,
  lastPart: 'afternoon',
  ...parts,
});

describe('mergeAbsences', () => {
  it('hides that someone fell ill on vacation: one absence, not two', () => {
    const vacation = away('layla', '2027-02-01', '2027-02-12');
    for (const sick of [
      away('layla', '2027-02-03', '2027-02-05'),
      away('layla', '2027-02-01', '2027-02-12'),
      away('layla', '2027-02-01', '2027-02-02'),
    ]) {
      expect(mergeAbsences([vacation, sick])).toEqual([vacation]);
      expect(mergeAbsences([sick, vacation])).toEqual([vacation]);
    }
  });

  it('goes on to the end of the later one', () => {
    expect(
      mergeAbsences([
        away('layla', '2027-02-10', '2027-02-19'),
        away('layla', '2027-02-01', '2027-02-12'),
        away('layla', '2027-02-18', '2027-02-22', { lastPart: 'morning' }),
      ]),
    ).toEqual([away('layla', '2027-02-01', '2027-02-22', { lastPart: 'morning' })]);
  });

  it('joins the ones that follow on from each other, to the half day', () => {
    expect(
      mergeAbsences([
        away('layla', '2027-02-01', '2027-02-02'),
        away('layla', '2027-02-03', '2027-02-04', { lastPart: 'morning' }),
        away('layla', '2027-02-04', '2027-02-05', { firstPart: 'afternoon' }),
      ]),
    ).toEqual([away('layla', '2027-02-01', '2027-02-05')]);
  });

  it('keeps apart what has work in between, and different people', () => {
    const rows = [
      away('layla', '2027-02-01', '2027-02-02', { lastPart: 'morning' }),
      away('omar', '2027-02-02', '2027-02-04'),
      away('layla', '2027-02-03', '2027-02-04'),
      away('layla', '2027-02-05', '2027-02-05', { firstPart: 'afternoon' }),
    ];
    expect(mergeAbsences(rows)).toEqual(rows);
  });

  it('puts the first to leave first', () => {
    const rows = [
      away('omar', '2027-02-02', '2027-02-04'),
      away('layla', '2027-02-02', '2027-02-02', { firstPart: 'afternoon' }),
      away('elin', '2027-02-01', '2027-02-01'),
    ];
    expect(mergeAbsences(rows).map((one) => one.userId)).toEqual(['elin', 'omar', 'layla']);
  });

  it('has nothing for nobody', () => {
    expect(mergeAbsences([])).toEqual([]);
  });
});

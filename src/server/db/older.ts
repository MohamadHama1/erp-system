// What comes after a place in a list with the newest first (SPEC-insights §6, T55): the condition for
// each kind of row in a customer's history. The IDs settle the order at the same moment.
import { and, eq, lt, or, type Column, type SQL } from 'drizzle-orm';
import type { DocumentStart, MomentStart } from '../../shared/insights/history.ts';

/** Rows with a time: before this moment, or at it with a lower ID. */
export const olderThan = (at: Column, id: Column, start: MomentStart): SQL | undefined =>
  or(lt(at, start.at), and(eq(at, start.at), lt(id, start.id)));

/** Rows with a day: before this day, or on it and made before that moment. */
export const datedBefore = (
  { day, madeAt, id }: { day: Column; madeAt: Column; id: Column },
  start: DocumentStart,
): SQL | undefined => or(lt(day, start.day), and(eq(day, start.day), olderThan(madeAt, id, start)));

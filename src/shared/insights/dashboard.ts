// What the dashboard's answer looks like (SPEC-insights §4, T53). A part the role may not see is
// missing, not empty: an Employee's answer has no figures and says nothing about what waits (ADM-1).
import type { IsoDate } from '../jurisdiction/types.ts';
import type { TaskPriority } from '../tasks/task.ts';

/** The most tasks and the most appointments it lists (§4). */
export const dashboardListSize = 8;

/** How many invoices, and what their customers still have to pay, incl. VAT. */
export interface OpenAmount {
  readonly count: number;
  readonly amount: number;
}

export interface DashboardTask {
  readonly id: string;
  readonly title: string;
  readonly dueOn: string;
  readonly due: 'overdue' | 'today';
  readonly priority: TaskPriority;
  /** Its project's name, or null without one. */
  readonly project: string | null;
}

export interface DashboardAppointment {
  readonly id: string;
  readonly title: string;
  /** On the company's clock, `2026-12-27T09:00`. */
  readonly from: string;
  readonly to: string;
  readonly place: string | null;
  /** Who is there, for Owners and Managers. An Employee's own appointments don't say. */
  readonly people?: readonly string[];
}

export interface Dashboard {
  /** The company's own day. */
  readonly today: IsoDate;
  /** What this person can act on. */
  readonly waiting?: {
    readonly overdue: OpenAmount;
    /** Numbers only: who is off, and why, stays out of a page others may see (§4). */
    readonly leave: number;
    readonly expenses: number;
  };
  /** Their own open tasks that are due today or overdue. */
  readonly tasks: { readonly total: number; readonly items: readonly DashboardTask[] };
  readonly appointments: {
    /** All of today's, also those that are over. */
    readonly total: number;
    /** Those that aren't over yet. */
    readonly left: number;
    readonly items: readonly DashboardAppointment[];
  };
  /** This month's so far, without VAT. */
  readonly income?: number;
  readonly openInvoices?: OpenAmount;
}

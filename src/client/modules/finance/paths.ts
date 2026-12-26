// Where the pages of expenses live (SPEC-finance §14), and what they tell each other when moving.
// That goes in the history's own state, never in the address: what's searched for is often a name
// (LOG-2).
import { workspaceHref } from '../identity/paths.ts';

/** The list, with the query it was left with. */
export function expensesHref(workspace: string, query = ''): string {
  return `${workspaceHref(workspace, '/expenses')}${query}`;
}

/** The monthly overview (T51). */
export function overviewHref(workspace: string): string {
  return `${expensesHref(workspace)}/overview`;
}

/** The form for a new one. It can start as the copy of a cancelled one. */
export function newExpenseHref(workspace: string, copyOf?: string): string {
  const from = copyOf === undefined ? '' : `?from=${encodeURIComponent(copyOf)}`;
  return `${expensesHref(workspace)}/new${from}`;
}

export function expenseHref(workspace: string, id: string): string {
  return `${expensesHref(workspace)}/${encodeURIComponent(id)}`;
}

export function editExpenseHref(workspace: string, id: string): string {
  return `${expenseHref(workspace, id)}/edit`;
}

/** The list: what's searched for, so going back finds the same ones, and what was just done. */
export interface ExpensesState {
  search?: string;
  /** One was deleted, for the list to say once. */
  deleted?: boolean;
}

/** One expense's pages. */
export interface ExpenseState {
  /** The list they were opened from: its query, and what was searched for. */
  list?: { query: string; search: string };
  /** What the form just did, for the expense's page to say once. */
  done?: 'added' | 'addedWithoutReceipt' | 'saved' | 'sentAgain';
}

/** Where "back to the list" goes: the list as it was left. */
export function backToExpenses(
  workspace: string,
  list: ExpenseState['list'],
): { to: string; state: ExpensesState } {
  return {
    to: expensesHref(workspace, list?.query),
    state: list === undefined ? {} : { search: list.search },
  };
}

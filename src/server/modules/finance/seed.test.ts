// The demo expenses are made up, fit the form's own checks, name only people of their own demo
// company, and were decided about by someone who may (SPEC-finance §4, §16). Their drawn receipts
// pass the same checks as an upload.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addDays } from '../../../shared/days.ts';
import { mayDecide, startsApproved } from '../../../shared/finance/approval.ts';
import { expenseBody, expenseProblem, expenseStatuses } from '../../../shared/finance/expense.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { demoCompanies } from '../identity/seed.ts';
import { checkReceipt } from './receipts.ts';
import { demoExpenses } from './seed.ts';

const today = '2027-01-13';

describe('the demo expenses', () => {
  it('are in both demo companies', () => {
    expect(Object.keys(demoExpenses)).toEqual(demoCompanies.map(({ slug }) => slug));
  });

  describe.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s',
    (slug, { country, people }) => {
      const all = demoExpenses[slug] ?? [];
      const roleOf = (email = '') => people.find((person) => person.email === email)?.role;

      it('pass the form’s checks, and one of each status is there', () => {
        for (const { supplier, amount, vatRate, description, daysAgo } of all) {
          const spentOn = addDays(today, -daysAgo);
          const input = { spentOn, supplier, amount, vatRate, description };
          expect(expenseBody.parse({ ...input, paidBy: null, receiptFrom: null })).toEqual({
            ...input,
            paidBy: null,
            receiptFrom: null,
          });
          const context = { country, smallBusinessExempt: false, today } as const;
          expect([supplier, expenseProblem(input, context)]).toEqual([supplier, undefined]);
        }
        expect(new Set(all.map(({ status }) => status))).toEqual(new Set(expenseStatuses));
      });

      it('were entered and decided about by people who may', () => {
        for (const one of all) {
          const role = roleOf(one.enteredBy);
          if (role === undefined) throw new Error(`nobody of ${slug}: ${one.enteredBy}`);
          if (!can(role, 'expenses:approve')) expect(one.paidBy).toBe(one.enteredBy);
          // What needs nobody's approval doesn't wait for one.
          const enteredBy = { userId: one.enteredBy, role };
          const atOnce = startsApproved(enteredBy, one.paidBy ?? null);
          expect([one.supplier, one.status === 'waiting']).toEqual([
            one.supplier,
            one.decidedBy === undefined,
          ]);
          if (atOnce) expect(one.decidedBy).toBe(one.enteredBy);
          if (one.decidedBy === undefined) continue;
          const decider = roleOf(one.decidedBy);
          if (decider === undefined) throw new Error(`nobody of ${slug}: ${one.decidedBy}`);
          expect(
            mayDecide({ userId: one.decidedBy, role: decider }, one.paidBy ?? null),
            one.supplier,
          ).toBe(true);
          if (one.repaidDaysAgo !== undefined) {
            expect(one.status).toBe('approved');
            expect(one.repaidDaysAgo).toBeLessThan(one.daysAgo);
          }
        }
      });

      it('have pictures that pass the upload’s checks, and some have no receipt', () => {
        const photos = all.flatMap(({ receipt }) =>
          typeof receipt === 'object' ? [receipt.photo] : [],
        );
        expect(photos).toHaveLength(2);
        for (const photo of photos) {
          expect(checkReceipt(readFileSync(`data/demo-receipts/${photo}.jpg`))).toMatchObject({
            ok: true,
            type: 'jpeg',
          });
        }
        expect(all.some(({ receipt }) => receipt === undefined)).toBe(true);
      });
    },
  );
});

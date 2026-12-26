// Turns a pack's dated VAT tables into the questions the rest of the app asks, so every country
// answers them the same way (SPEC-jurisdiction §2).
import { inForce } from './dated.ts';
import type { Dated, SmallBusinessExemption, VatRate, VatRules } from './types.ts';

export function vatRules(
  rateTable: readonly Dated<VatRate>[],
  smallBusinessExemption: readonly Dated<SmallBusinessExemption>[],
  simplifiedInvoiceLimits: readonly Dated<number>[],
): VatRules {
  const rate: VatRules['rate'] = (id, on) =>
    inForce(rateTable, on).find((entry) => entry.value.id === id)?.value;
  return {
    rateTable,
    smallBusinessExemption,
    simplifiedInvoiceLimits,
    simplifiedInvoiceLimit: (on) => inForce(simplifiedInvoiceLimits, on)[0]?.value,
    rates: (on) => inForce(rateTable, on).map((entry) => entry.value),
    rate,
    rateChange: (id, from, to) => {
      const before = rate(id, from);
      return rateTable
        .filter(({ value, validFrom }) => value.id === id && from < validFrom && validFrom <= to)
        .filter(({ value }) => value.basisPoints !== before?.basisPoints)
        .map(({ validFrom }) => validFrom)
        .sort()[0];
    },
  };
}

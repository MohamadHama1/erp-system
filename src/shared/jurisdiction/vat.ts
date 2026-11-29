// Turns a pack's dated VAT tables into the questions the rest of the app asks, so every country
// answers them the same way (SPEC-jurisdiction §2).
import { inForce } from './dated.ts';
import type { Dated, SmallBusinessExemption, VatRate, VatRules } from './types.ts';

export function vatRules(
  rateTable: readonly Dated<VatRate>[],
  smallBusinessExemption: readonly Dated<SmallBusinessExemption>[],
): VatRules {
  return {
    rateTable,
    smallBusinessExemption,
    rates: (on) => inForce(rateTable, on).map((entry) => entry.value),
    rate: (id, on) => inForce(rateTable, on).find((entry) => entry.value.id === id)?.value,
  };
}

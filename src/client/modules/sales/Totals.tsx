// What the lines come to (SPEC-sales §4): net, VAT for each rate, and the total. An exempt company
// has the total alone.
import { useTranslation } from 'react-i18next';
import type { Totals as SaleTotals } from '../../../shared/jurisdiction/money.ts';
import type { VatContext } from '../../../shared/sales/lines.ts';
import { maxTotal } from '../../../shared/sales/lines.ts';
import { formatAmount, formatMoney, formatRate } from '../../../shared/sales/amounts.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { Money } from './Money.tsx';

interface TotalsProps {
  /** Undefined when it comes to more than a document can hold. */
  totals: Omit<SaleTotals, 'lineNets'> | undefined;
  vat: Pick<VatContext, 'country' | 'smallBusinessExempt'>;
}

export function Totals({ totals, vat: { country, smallBusinessExempt } }: TotalsProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  // Kept in one piece inside a sentence that runs from right to left, with a minus in its place.
  const apart = (text: string) => `\u2066${text}\u2069`;
  if (totals === undefined) {
    return (
      <p className="field-error">
        {t('sales.totals.tooLarge', { max: formatMoney(maxTotal, country, language) })}
      </p>
    );
  }
  return (
    <dl className="sale-totals">
      {!smallBusinessExempt && (
        <>
          <div>
            <dt>{t('sales.totals.net')}</dt>
            <dd>
              <Money>{formatAmount(totals.net, language)}</Money>
            </dd>
          </div>
          {totals.perRate.map(({ basisPoints, net, vat }) => (
            <div key={basisPoints}>
              <dt>
                {t('sales.totals.vat', {
                  rate: apart(formatRate(basisPoints, language)),
                  net: apart(formatAmount(net, language)),
                })}
              </dt>
              <dd>
                <Money>{formatAmount(vat, language)}</Money>
              </dd>
            </div>
          ))}
        </>
      )}
      <div className="sale-totals-sum">
        <dt>{smallBusinessExempt ? t('sales.totals.totalExempt') : t('sales.totals.total')}</dt>
        <dd>
          <Money>{formatMoney(totals.total, country, language)}</Money>
        </dd>
      </div>
    </dl>
  );
}

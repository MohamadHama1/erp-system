// The lines of a quote or an invoice (SPEC-sales §4, §16, T42, T43): each with what it's
// for, how much, the price and the VAT rate, and what it comes to as it's typed.
// - The order changes by button, so it works the same by touch, by keyboard and with a screen
//   reader. The focus follows the line that moved, and what happened is said.
// - Prices are net and in the company's currency. An exempt company sees no VAT rate.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { VatRateId } from '../../../shared/jurisdiction/types.ts';
import { formatAmount, formatQuantity, formatRate } from '../../../shared/sales/amounts.ts';
import {
  maxExemptReason,
  maxLineDescription,
  maxLines,
  maxQuantity,
  maxUnitPrice,
  ratesFor,
  units,
  type Unit,
  type VatContext,
} from '../../../shared/sales/lines.ts';
import { SelectField, TextField } from '../../components/ui/fields.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { Money } from './Money.tsx';
import { unprintableHere } from './gaps.ts';
import { lineField, moved, newLine, type DraftErrors, type LineDraft } from './document-draft.ts';

/** A longer text can be pasted and is then said to be too long, rather than cut without a word. */
const roomToPaste = 10;

/** The fields of a line, in the order the first mistake is looked for. */
export const lineFieldOrder = ['description', 'quantity', 'unitPrice', 'exemptReason'] as const;
type LineField = (typeof lineFieldOrder)[number];

/** The element a line's field is, so the form can move the focus to it. */
export const lineFieldId = (id: string, key: string, field: string) => `${id}-line-${key}-${field}`;

interface LinesEditorProps {
  id: string;
  lines: readonly LineDraft[];
  /** Whose rates there are to choose from, on the day that counts. */
  vat: VatContext;
  errors: DraftErrors;
  nets: ReadonlyMap<string, number>;
  onChange: (lines: readonly LineDraft[], changed?: string) => void;
  /** What the lines come to, under them. */
  children: ReactNode;
}

export function LinesEditor({
  id,
  lines,
  vat,
  errors,
  nets,
  onChange,
  children,
}: LinesEditorProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const [said, setSaid] = useState('');
  // Names the lines added here. The ones loaded are named by their place, so these never clash.
  const added = useRef(0);
  /** What gets the focus once the lines have been drawn again. */
  const focusNext = useRef<string | undefined>(undefined);
  const { country, smallBusinessExempt } = vat;
  const { code: currency } = getJurisdiction(country).currency;
  const number = new Intl.NumberFormat(language);

  useEffect(() => {
    if (focusNext.current === undefined) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = undefined;
  }, [lines]);

  const rates = ratesFor(vat).map(({ id: rate, basisPoints }) => ({
    value: rate,
    label: t('sales.rate', {
      rate: formatRate(basisPoints, language),
      name: t(`sales.rates.${rate}`),
    }),
  }));

  function edit(key: string, change: Partial<LineDraft>): void {
    const field = Object.keys(change)[0] ?? '';
    onChange(
      lines.map((line) => (line.key === key ? { ...line, ...change } : line)),
      lineField(key, field),
    );
  }

  function add(): void {
    added.current += 1;
    const line = newLine(`new-${added.current}`);
    focusNext.current = lineFieldId(id, line.key, 'description');
    setSaid('');
    onChange([...lines, line]);
  }

  function move(key: string, step: -1 | 1): void {
    const next = moved(lines, key, step);
    const at = next.findIndex((line) => line.key === key);
    // At either end this button can't go further, so the other one gets the focus.
    const goesOn = step === -1 ? at > 0 : at < next.length - 1;
    const button = goesOn === (step === -1) ? 'up' : 'down';
    focusNext.current = lineFieldId(id, key, button);
    setSaid(t('sales.lines.isNow', { number: number.format(at + 1) }));
    onChange(next);
  }

  function remove(index: number): void {
    const next = lines.filter((_, at) => at !== index);
    const neighbour = next[Math.min(index, next.length - 1)];
    focusNext.current =
      neighbour === undefined ? `${id}-add` : lineFieldId(id, neighbour.key, 'description');
    setSaid(t('sales.lines.removed', { number: number.format(index + 1) }));
    onChange(next);
  }

  function errorOf(line: LineDraft, field: LineField): string | undefined {
    const code = errors[lineField(line.key, field)];
    if (code === undefined) {
      return field === 'description' || field === 'exemptReason'
        ? unprintableHere(t, line[field])
        : undefined;
    }
    if (code === 'too_big') {
      const max = field === 'description' ? maxLineDescription : maxExemptReason;
      return t('sales.lines.errors.tooLong', { max: number.format(max) });
    }
    if (field === 'description' && code === 'too_small') return t('sales.lines.errors.description');
    if (field === 'exemptReason' && code === 'missing') return t('sales.lines.errors.reason');
    if (field === 'quantity') {
      return t('sales.lines.errors.quantity', { max: formatQuantity(maxQuantity, language) });
    }
    if (field === 'unitPrice') {
      return code === 'missing'
        ? t('sales.lines.errors.price')
        : t('sales.lines.errors.priceNumber', {
            example: formatAmount(124_950, language),
            max: formatAmount(maxUnitPrice, language),
          });
    }
    return t('sales.lines.errors.invalid');
  }

  return (
    <section className="card members-card" aria-labelledby={`${id}-lines`}>
      <h3 id={`${id}-lines`} className="members-card-title">
        {t('sales.lines.title')}
      </h3>
      <p className="members-card-intro">
        {smallBusinessExempt
          ? t('sales.lines.introExempt', { currency, company: session.workspace.name })
          : t('sales.lines.intro', { currency })}
      </p>
      <ol className="sale-lines">
        {lines.map((line, index) => {
          const place = number.format(index + 1);
          const net = nets.get(line.key);
          const fieldId = (field: string) => lineFieldId(id, line.key, field);
          return (
            <li key={line.key}>
              <div className="sale-line" role="group" aria-labelledby={fieldId('title')}>
                <div className="sale-line-top">
                  <h4 id={fieldId('title')} className="sale-line-title">
                    {t('sales.lines.line', { number: place })}
                  </h4>
                  <div className="sale-line-buttons">
                    <IconButton
                      id={fieldId('up')}
                      label={t('sales.lines.up', { number: place })}
                      disabled={index === 0}
                      onClick={() => move(line.key, -1)}
                    >
                      <ArrowUp className="size-4.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      id={fieldId('down')}
                      label={t('sales.lines.down', { number: place })}
                      disabled={index === lines.length - 1}
                      onClick={() => move(line.key, 1)}
                    >
                      <ArrowDown className="size-4.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={t('sales.lines.remove', { number: place })}
                      onClick={() => remove(index)}
                    >
                      <Trash2 className="size-4.5" aria-hidden="true" />
                    </IconButton>
                  </div>
                </div>
                <div className="sale-line-fields" data-exempt={smallBusinessExempt}>
                  <TextField
                    id={fieldId('description')}
                    label={t('sales.lines.description')}
                    value={line.description}
                    error={errorOf(line, 'description')}
                    maxLength={maxLineDescription * roomToPaste}
                    lines={2}
                    wide
                    onChange={(description) => edit(line.key, { description })}
                  />
                  <TextField
                    id={fieldId('quantity')}
                    label={t('sales.lines.quantity')}
                    value={line.quantity}
                    error={errorOf(line, 'quantity')}
                    maxLength={20}
                    inputMode="decimal"
                    ltr
                    onChange={(quantity) => edit(line.key, { quantity })}
                  />
                  <SelectField<Unit>
                    id={fieldId('unit')}
                    label={t('sales.lines.unit')}
                    value={line.unit}
                    options={units.map((unit) => ({
                      value: unit,
                      label: t(`sales.units.${unit}`),
                    }))}
                    onChange={(unit) => edit(line.key, { unit: unit === '' ? line.unit : unit })}
                  />
                  <TextField
                    id={fieldId('unitPrice')}
                    label={t('sales.lines.unitPrice')}
                    value={line.unitPrice}
                    error={errorOf(line, 'unitPrice')}
                    maxLength={20}
                    // Not `decimal`: that keyboard has no minus on every phone, and a discount
                    // needs one.
                    inputMode="text"
                    ltr
                    onChange={(unitPrice) => edit(line.key, { unitPrice })}
                  />
                  {!smallBusinessExempt && (
                    <SelectField<VatRateId>
                      wide
                      id={fieldId('vatRate')}
                      label={t('sales.lines.vat')}
                      value={
                        rates.some(({ value }) => value === line.vatRate)
                          ? (line.vatRate ?? '')
                          : ''
                      }
                      {...(rates.some(({ value }) => value === line.vatRate)
                        ? {}
                        : { placeholder: t('sales.lines.chooseVat') })}
                      options={rates}
                      onChange={(vatRate) =>
                        edit(line.key, { vatRate: vatRate === '' ? null : vatRate })
                      }
                    />
                  )}
                  <p className="field sale-line-net">
                    <span className="field-label">
                      {smallBusinessExempt
                        ? t('sales.lines.amountExempt')
                        : t('sales.lines.amount')}
                    </span>
                    <span className="sale-line-amount">
                      {net === undefined ? '–' : <Money>{formatAmount(net, language)}</Money>}
                    </span>
                  </p>
                  {!smallBusinessExempt && line.vatRate === 'exempt' && (
                    <TextField
                      id={fieldId('exemptReason')}
                      label={t('sales.lines.reason')}
                      hint={t('sales.lines.reasonHint')}
                      value={line.exemptReason}
                      error={errorOf(line, 'exemptReason')}
                      maxLength={maxExemptReason * roomToPaste}
                      wide
                      onChange={(exemptReason) => edit(line.key, { exemptReason })}
                    />
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="visually-hidden" role="status">
        {said}
      </p>
      {lines.length < maxLines ? (
        <button
          id={`${id}-add`}
          type="button"
          className="button-secondary sale-lines-add"
          onClick={add}
        >
          <Plus className="button-icon" aria-hidden="true" />
          {t('sales.lines.add')}
        </button>
      ) : (
        <p id={`${id}-add`} tabIndex={-1} className="field-hint">
          {t('sales.lines.full', { max: number.format(maxLines) })}
        </p>
      )}
      {children}
    </section>
  );
}

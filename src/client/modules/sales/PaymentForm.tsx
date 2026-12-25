// Entering the day an invoice was paid, or for a cancellation the day the money went back (SPEC-sales
// §6, T45). Always all of it, so there's no amount to fill in. It starts at today, and takes only the
// days the server does.
import { useId, useState, type FormEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { DateField } from '../../components/ui/fields.tsx';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { QuestionCard } from './DocumentParts.tsx';

interface PaymentFormProps {
  /** The money goes back, rather than comes in. */
  repays: boolean;
  /** The first and the last day there is to choose. */
  days: { from: string; to: string };
  titleRef: Ref<HTMLHeadingElement>;
  busy: boolean;
  onEnter: (day: string) => void;
  onCancel: () => void;
}

export function PaymentForm({
  repays,
  days: { from, to },
  titleRef,
  busy,
  onEnter,
  onCancel,
}: PaymentFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const [day, setDay] = useState(to);
  const [isWrong, setIsWrong] = useState(false);

  function enter(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (day < from || day > to) {
      setIsWrong(true);
      document.getElementById(id)?.focus();
      return;
    }
    onEnter(day);
  }

  const save = repays ? t('invoices.payment.markRepaid') : t('invoices.payment.mark');
  return (
    <QuestionCard
      title={repays ? t('invoices.payment.titleRepaid') : t('invoices.payment.title')}
      titleRef={titleRef}
      text={repays ? t('invoices.payment.textRepaid') : t('invoices.payment.text')}
    >
      <form className="payment-form" noValidate onSubmit={enter}>
        <DateField
          id={id}
          label={repays ? t('invoices.payment.dayRepaid') : t('invoices.payment.day')}
          value={day}
          min={from}
          max={to}
          error={
            isWrong
              ? t('invoices.payment.wrongDay', {
                  from: formatDay(from, language),
                  to: formatDay(to, language),
                })
              : undefined
          }
          onChange={(value) => {
            setDay(value);
            setIsWrong(false);
          }}
        />
        <div className="button-row">
          <button type="submit" className="button-primary" aria-busy={busy}>
            {busy ? t('invoices.payment.saving') : save}
          </button>
          <button type="button" className="button-secondary" onClick={onCancel}>
            {t('sales.detail.notYet')}
          </button>
        </div>
      </form>
    </QuestionCard>
  );
}

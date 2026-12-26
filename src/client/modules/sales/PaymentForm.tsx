// Entering the day an invoice was paid, or for a cancellation the day the money went back (SPEC-sales
// §6, T45). Always all of it, so there's no amount to fill in. It starts at today, and takes only the
// days the server does.
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { DayQuestion } from '../../components/PageParts.tsx';

interface PaymentFormProps extends Omit<
  ComponentProps<typeof DayQuestion>,
  'title' | 'text' | 'label' | 'save'
> {
  /** The money goes back, rather than comes in. */
  repays: boolean;
}

export function PaymentForm({ repays, ...question }: PaymentFormProps) {
  const { t } = useTranslation();
  return repays ? (
    <DayQuestion
      {...question}
      title={t('invoices.payment.titleRepaid')}
      text={t('invoices.payment.textRepaid')}
      label={t('invoices.payment.dayRepaid')}
      save={t('invoices.payment.markRepaid')}
    />
  ) : (
    <DayQuestion
      {...question}
      title={t('invoices.payment.title')}
      text={t('invoices.payment.text')}
      label={t('invoices.payment.day')}
      save={t('invoices.payment.mark')}
    />
  );
}

// Writing and changing an invoice (SPEC-sales §5, §16, T43), at /c/<workspace>/invoices/new and
// …/invoices/<id>/edit: the shared form (DocumentForm.tsx), with when it was delivered or done and
// how many days there are to pay.
import { useTranslation } from 'react-i18next';
import { maxPaymentTermsDays } from '../../../shared/company/profile.ts';
import { lastDay } from '../../../shared/sales/document.ts';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import { DateField, TextField } from '../../components/ui/fields.tsx';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { DocumentFormPage, type DocumentFormKind, type OwnFieldsProps } from './DocumentForm.tsx';
import {
  checkInvoice,
  emptyInvoice,
  invoiceDraftOf,
  previewInvoice,
  withSupplyFrom,
  type InvoiceDraft,
} from './invoice-draft.ts';

function InvoiceFields({ id, draft, errors, edit }: OwnFieldsProps<InvoiceDraft>) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const number = new Intl.NumberFormat(language);
  const supplyError = (field: 'supplyFrom' | 'supplyTo') => {
    const code = errors[field];
    if (code === undefined) return undefined;
    return code === 'order'
      ? t('invoices.form.errors.supplyOrder')
      : t('invoices.form.errors.supply');
  };
  return (
    <>
      <DateField
        id={id('supplyFrom')}
        label={t('invoices.form.supplyFrom')}
        value={draft.supplyFrom}
        error={supplyError('supplyFrom')}
        max={lastDay}
        onChange={(supplyFrom) => edit(withSupplyFrom(draft, supplyFrom), 'supplyFrom', 'supplyTo')}
      />
      <DateField
        id={id('supplyTo')}
        label={t('invoices.form.supplyTo')}
        hint={t('invoices.form.supplyHint')}
        value={draft.supplyTo}
        error={supplyError('supplyTo')}
        max={lastDay}
        onChange={(supplyTo) => edit({ supplyTo }, 'supplyTo')}
      />
      <TextField
        id={id('paymentTermsDays')}
        label={t('invoices.form.paymentTerms')}
        hint={t('invoices.form.paymentTermsHint')}
        value={draft.paymentTermsDays}
        error={
          errors['paymentTermsDays'] === undefined
            ? undefined
            : t('invoices.form.errors.paymentTerms', { max: number.format(maxPaymentTermsDays) })
        }
        maxLength={10}
        inputMode="numeric"
        ltr
        onChange={(paymentTermsDays) => edit({ paymentTermsDays }, 'paymentTermsDays')}
      />
    </>
  );
}

const invoiceForm: DocumentFormKind<InvoiceDraft, Invoice> = {
  of: 'invoices',
  fields: ['supplyFrom', 'supplyTo', 'paymentTermsDays'],
  Fields: InvoiceFields,
  empty: (context, { paymentTermsDays }) => emptyInvoice(context, paymentTermsDays),
  draftOf: invoiceDraftOf,
  check: checkInvoice,
  preview: previewInvoice,
};

export default function InvoiceFormPage() {
  return <DocumentFormPage kind={invoiceForm} />;
}

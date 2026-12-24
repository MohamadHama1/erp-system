// Writing and changing a quote (SPEC-sales §3, §16, T42), at /c/<workspace>/quotes/new and
// …/quotes/<id>/edit: the shared form (DocumentForm.tsx), with how long the quote is valid.
import { useTranslation } from 'react-i18next';
import { lastDay } from '../../../shared/sales/document.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import { DateField } from '../../components/ui/fields.tsx';
import { DocumentFormPage, type DocumentFormKind, type OwnFieldsProps } from './DocumentForm.tsx';
import {
  checkQuote,
  emptyQuote,
  previewQuote,
  quoteDraftOf,
  type QuoteDraft,
} from './quote-draft.ts';

function QuoteFields({ id, draft, errors, edit, basis }: OwnFieldsProps<QuoteDraft>) {
  const { t } = useTranslation();
  return (
    <DateField
      id={id('validUntil')}
      label={t('quotes.form.validUntil')}
      value={draft.validUntil}
      error={errors['validUntil'] === undefined ? undefined : t('quotes.form.errors.validUntil')}
      min={basis.today}
      max={lastDay}
      onChange={(validUntil) => edit({ validUntil }, 'validUntil')}
    />
  );
}

const quoteForm: DocumentFormKind<QuoteDraft, Quote> = {
  of: 'quotes',
  fields: ['validUntil'],
  Fields: QuoteFields,
  empty: emptyQuote,
  draftOf: quoteDraftOf,
  check: checkQuote,
  preview: previewQuote,
};

export default function QuoteFormPage() {
  return <DocumentFormPage kind={quoteForm} />;
}

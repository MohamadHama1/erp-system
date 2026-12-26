// What an expense's page asks before it's rejected or cancelled (SPEC-finance §4, T50): why. A rejection
// can go without a note, and a cancellation can't.
import { useId, useState, type FormEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { maxReasonLength } from '../../../shared/finance/expense.ts';
import { QuestionCard } from '../../components/PageParts.tsx';
import { TextField } from '../../components/ui/fields.tsx';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';

/** A longer text can be pasted, and is then said to be too long rather than cut without a word. */
const roomToPaste = maxReasonLength * 10;

interface ReasonQuestionProps {
  of: 'reject' | 'cancel';
  titleRef: Ref<HTMLHeadingElement>;
  busy: boolean;
  onAnswer: (reason: string) => void;
  onCancel: () => void;
}

export function ReasonQuestion({ of, titleRef, busy, onAnswer, onCancel }: ReasonQuestionProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<'missing' | 'too-long' | undefined>();

  function answer(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy) return;
    const { length } = reason.trim();
    if (length > maxReasonLength || (length === 0 && of === 'cancel')) {
      setProblem(length === 0 ? 'missing' : 'too-long');
      document.getElementById(id)?.focus();
      return;
    }
    onAnswer(reason);
  }

  const max = new Intl.NumberFormat(language).format(maxReasonLength);
  const error =
    problem === 'missing'
      ? t('expenses.cancel.missing')
      : t('expenses.form.errors.tooLong', { max });
  return (
    <QuestionCard
      titleRef={titleRef}
      title={t(`expenses.${of}.title`)}
      text={t(`expenses.${of}.text`)}
    >
      <form className="question-form question-reason" noValidate onSubmit={answer}>
        <TextField
          id={id}
          label={t(`expenses.${of}.reason`)}
          hint={t(`expenses.${of}.hint`)}
          value={reason}
          error={problem === undefined ? undefined : error}
          maxLength={roomToPaste}
          lines={3}
          onChange={(value) => {
            setReason(value);
            setProblem(undefined);
          }}
        />
        <div className="button-row">
          <button type="submit" className="button-primary button-danger" aria-busy={busy}>
            {t(`expenses.${of}.confirm`)}
          </button>
          <button type="button" className="button-secondary" onClick={onCancel}>
            {t('sales.detail.notYet')}
          </button>
        </div>
      </form>
    </QuestionCard>
  );
}

// The parts that the page of one thing is made of (SPEC-sales §16, SPEC-finance §14, T42, T50): the way
// back, its buttons, what was just done, and what it asks first.
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { formatDay } from '../lib/dates.ts';
import { usePreferences } from '../lib/PreferencesProvider.tsx';
import { DateField } from './ui/fields.tsx';

export function BackLink({
  to,
  state,
  children,
}: {
  to: string;
  state?: unknown;
  children: string;
}) {
  return (
    <Link to={to} state={state} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {children}
    </Link>
  );
}

interface ActionButtonProps {
  icon: LucideIcon;
  /** The next step: the page's one filled button. */
  main?: boolean;
  busy: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  onClick: () => void;
  children: string;
}

export function ActionButton({
  icon: Icon,
  main = false,
  busy,
  buttonRef,
  onClick,
  children,
}: ActionButtonProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={main ? 'button-primary' : 'button-secondary'}
      aria-busy={busy}
      onClick={onClick}
    >
      <Icon className="button-icon" aria-hidden="true" />
      {children}
    </button>
  );
}

/** What was done or went wrong, said once at the top of the page. It takes the focus. */
export function PageMessage({
  tone,
  boxRef,
  children,
}: {
  tone: 'notice' | 'alert';
  boxRef: Ref<HTMLParagraphElement>;
  children: string;
}) {
  return (
    <p
      ref={boxRef}
      tabIndex={-1}
      className={tone === 'alert' ? 'form-alert' : 'form-notice'}
      role={tone === 'alert' ? 'alert' : 'status'}
    >
      {children}
    </p>
  );
}

interface QuestionCardProps {
  title: string;
  titleRef: Ref<HTMLHeadingElement>;
  text: string;
  /** How it's answered. */
  children: ReactNode;
}

/** Something the page asks before it goes on. */
export function QuestionCard({ title, titleRef, text, children }: QuestionCardProps) {
  const id = useId();
  return (
    <section className="card members-card project-question" aria-labelledby={id}>
      <h3 id={id} ref={titleRef} tabIndex={-1} className="members-card-title">
        {title}
      </h3>
      <p className="members-card-intro">{text}</p>
      {children}
    </section>
  );
}

interface QuestionProps extends Omit<QuestionCardProps, 'children'> {
  /** The answer that does it. */
  yes: string;
  no: string;
  busy: boolean;
  /** It deletes something. */
  danger?: boolean;
  onYes: () => void;
  onNo: () => void;
}

/** What's asked before something that can't be undone. */
export function Question({
  title,
  titleRef,
  text,
  yes,
  no,
  busy,
  danger = false,
  onYes,
  onNo,
}: QuestionProps) {
  return (
    <QuestionCard title={title} titleRef={titleRef} text={text}>
      <div className="button-row">
        <button
          type="button"
          className={danger ? 'button-primary button-danger' : 'button-primary'}
          aria-busy={busy}
          onClick={onYes}
        >
          {yes}
        </button>
        <button type="button" className="button-secondary" onClick={onNo}>
          {no}
        </button>
      </div>
    </QuestionCard>
  );
}

interface DayQuestionProps {
  titleRef: Ref<HTMLHeadingElement>;
  title: string;
  text: string;
  /** The field's name. */
  label: string;
  /** The first and the last day there is to choose. It starts at the last. */
  days: { from: string; to: string };
  save: string;
  busy: boolean;
  onEnter: (day: string) => void;
  onCancel: () => void;
}

/** Asks which day something happened, such as when an invoice was paid (T45). */
export function DayQuestion({
  titleRef,
  title,
  text,
  label,
  days: { from, to },
  save,
  busy,
  onEnter,
  onCancel,
}: DayQuestionProps) {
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

  return (
    <QuestionCard title={title} titleRef={titleRef} text={text}>
      <form className="question-form" noValidate onSubmit={enter}>
        <DateField
          id={id}
          label={label}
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

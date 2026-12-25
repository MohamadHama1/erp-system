// Form fields: a label, the input, a hint and what's wrong, tied together for screen readers
// (aria-describedby, aria-invalid). Numbers, codes and emails read left to right in every language;
// names and addresses follow the text they're written in.
import type { ReactNode, Ref } from 'react';

interface Described {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  /** Spans the whole row of the card's grid. */
  wide?: boolean;
}

export const describedBy = (id: string, hint: boolean, error: boolean) =>
  [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;

export function Messages({ id, hint, error }: Pick<Described, 'id' | 'hint' | 'error'>) {
  return (
    <>
      {hint !== undefined && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </>
  );
}

interface TextFieldProps extends Described {
  value: string;
  onChange: (value: string) => void;
  /** Numbers, codes and emails: left to right in every language. */
  ltr?: boolean;
  type?: 'text' | 'email' | 'tel';
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  autoComplete?: string;
  maxLength: number;
  inputRef?: Ref<HTMLInputElement>;
  /** A textarea, one entry per line. */
  lines?: number;
}

export function TextField({
  id,
  label,
  hint,
  error,
  wide = false,
  value,
  onChange,
  ltr = false,
  type = 'text',
  inputMode,
  autoComplete = 'off',
  maxLength,
  inputRef,
  lines,
}: TextFieldProps) {
  const shared = {
    id,
    className: 'input',
    value,
    dir: ltr ? 'ltr' : 'auto',
    spellCheck: false,
    autoComplete,
    'aria-invalid': error !== undefined,
    'aria-describedby': describedBy(id, hint !== undefined, error !== undefined),
  } as const;
  return (
    <div className={wide ? 'field field-wide' : 'field'}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {lines === undefined ? (
        <input
          {...shared}
          ref={inputRef}
          type={type}
          inputMode={inputMode}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <textarea
          {...shared}
          rows={lines}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <Messages id={id} hint={hint} error={error} />
    </div>
  );
}

interface DateFieldProps extends Described {
  /** YYYY-MM-DD, or empty. */
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}

/** A day, with the browser's own date picker, written as the reader's browser writes dates. */
export function DateField({
  id,
  label,
  hint,
  error,
  wide = false,
  value,
  min,
  max,
  onChange,
}: DateFieldProps) {
  return (
    <div className={wide ? 'field field-wide' : 'field'}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type="date"
        value={value}
        min={min}
        max={max}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(id, hint !== undefined, error !== undefined)}
        onChange={(event) => onChange(event.target.value)}
      />
      <Messages id={id} hint={hint} error={error} />
    </div>
  );
}

interface TimeFieldProps extends Described {
  /** HH:MM, or empty. */
  value: string;
  onChange: (value: string) => void;
}

/** A time of day, to the minute, written as the reader's browser writes times. */
export function TimeField({
  id,
  label,
  hint,
  error,
  wide = false,
  value,
  onChange,
}: TimeFieldProps) {
  return (
    <div className={wide ? 'field field-wide' : 'field'}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type="time"
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(id, hint !== undefined, error !== undefined)}
        onChange={(event) => onChange(event.target.value)}
      />
      <Messages id={id} hint={hint} error={error} />
    </div>
  );
}

interface SelectFieldProps<T extends string> extends Described {
  value: T | '';
  options: readonly { value: T; label: string }[];
  /** The empty choice's text, such as "Choose…". Left out where something is always chosen. */
  placeholder?: string;
  onChange: (value: T | '') => void;
}

export function SelectField<T extends string>({
  id,
  label,
  hint,
  error,
  wide = false,
  value,
  options,
  placeholder,
  onChange,
}: SelectFieldProps<T>) {
  return (
    <div className={wide ? 'field field-wide' : 'field'}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="input"
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy(id, hint !== undefined, error !== undefined)}
        onChange={(event) => {
          const chosen = options.find((option) => option.value === event.target.value);
          onChange(chosen === undefined ? '' : chosen.value);
        }}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Messages id={id} hint={hint} error={error} />
    </div>
  );
}

interface CheckFieldProps {
  id: string;
  label: ReactNode;
  hint: ReactNode;
  error?: string | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function CheckField({ id, label, hint, error, checked, onChange }: CheckFieldProps) {
  return (
    <div className="field field-wide company-check">
      <label className="check" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy(id, true, error !== undefined)}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{label}</span>
      </label>
      <p id={`${id}-hint`} className="field-hint company-check-hint">
        {hint}
      </p>
      {error !== undefined && (
        <p id={`${id}-error`} className="field-error company-check-hint">
          {error}
        </p>
      )}
    </div>
  );
}

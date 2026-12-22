// One value changed in place on a person's page (SPEC-staff §3, §7): their own phone number, or the
// days an Owner adds to a leave year. A button opens the field, and Escape or Cancel keeps the value
// as it was. Closing it gives the focus back to the button.
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';

/** How a save went: a session that has ended goes to the login page by itself. */
export type Saved = 'saved' | 'ended' | { problem: string };

interface InlineEditProps {
  /** What the field starts with. */
  value: string;
  openLabel: string;
  savedText: string;
  save: (typed: string) => Promise<Saved>;
  /** The field, with its own label and hint. */
  children: (field: {
    id: string;
    inputRef: Ref<HTMLInputElement>;
    value: string;
    error: string | undefined;
    onChange: (value: string) => void;
  }) => ReactNode;
}

export function InlineEdit({ value, openLabel, savedText, save, children }: InlineEditProps) {
  const { t } = useTranslation();
  const id = useId();
  const [typed, setTyped] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const open = useRef<HTMLButtonElement>(null);
  // Once the form has been opened, closing it gives the focus back to its button.
  const wasOpen = useRef(false);
  const editing = typed !== undefined;

  useEffect(() => {
    if (editing) {
      wasOpen.current = true;
      input.current?.select();
    } else if (wasOpen.current) open.current?.focus();
  }, [editing]);

  const unsaved = useCallback(() => typed !== undefined && typed.trim() !== value, [typed, value]);

  function close(): void {
    setTyped(undefined);
    setProblem(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || typed === undefined) return;
    setProblem(undefined);
    setBusy(true);
    const result = await save(typed);
    setBusy(false);
    if (result === 'saved') {
      setSaved(true);
      close();
    } else if (result !== 'ended') {
      setProblem(result.problem);
      input.current?.focus();
    }
  }

  return (
    <>
      <UnsavedChanges unsaved={unsaved} />
      {editing ? (
        <form
          className="inline-edit"
          noValidate
          onSubmit={(event) => void submit(event)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
        >
          {children({
            id: `${id}-field`,
            inputRef: input,
            value: typed,
            error: problem,
            onChange: (next) => {
              setTyped(next);
              setProblem(undefined);
            },
          })}
          <div className="inline-edit-buttons">
            <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
              {busy ? t('customers.form.saving') : t('customers.form.save')}
            </button>
            <button type="button" className="button-secondary" onClick={close}>
              {t('customers.form.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button
          ref={open}
          type="button"
          className="text-link inline-edit-open"
          onClick={() => {
            setSaved(false);
            // A save that failed after Cancel has left its problem behind.
            setProblem(undefined);
            setTyped(value);
          }}
        >
          {openLabel}
        </button>
      )}
      <span className="inline-edit-saved" role="status">
        {saved && !editing ? savedText : ''}
      </span>
    </>
  );
}

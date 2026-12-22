// The notes on a customer's page (SPEC-customers §6, §10, T33): everyone writes, the author changes
// their own, and the author, an Owner or a Manager deletes one after a question. An archived
// customer's can only be read. The server checks all of it again (ADM-1).
// - A note's text is shown as text, with its line breaks, each line in its own direction, and its
//   links aren't links: anyone in the company can write one.
// - The field never cuts a pasted text short: it says how long the text is, and what to do.
// - Leaving with a half-written note asks first.
import { Pencil, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  maxNoteLength,
  noteBody,
  type Note,
  type NoteInput,
  type NotePage,
} from '../../../shared/customers/note.ts';
import { describedBy, Messages } from '../../components/ui/fields.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';

/** From here on the field says how long the text is. */
const nearlyFull = maxNoteLength * 0.9;

type Problem = 'failed' | 'archived' | 'gone';

interface CustomerNotesProps {
  /** The customer's API address. */
  path: string;
  archived: boolean;
  /** Whether the reader may delete anyone's note. */
  canManage: boolean;
  onSessionEnded: () => void;
  /** The customer was deleted meanwhile. */
  onGone: () => void;
}

export function CustomerNotes({
  path,
  archived,
  canManage,
  onSessionEnded,
  onGone,
}: CustomerNotesProps) {
  const { t } = useTranslation();
  const id = useId();
  const base = `${path}/notes`;
  const [notes, setNotes] = useState<Note[] | undefined>();
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');
  /** For screen readers: the note itself shows everyone else what happened. */
  const [said, setSaid] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  // The first of the older notes just shown takes the focus: the button may be gone.
  const firstOlder = useRef<string | undefined>(undefined);
  const list = useRef<HTMLUListElement>(null);
  /** The fields with text that isn't saved: "new", or a note's ID. */
  const unsaved = useRef(new Set<string>());
  const markUnsaved = useCallback((field: string, dirty: boolean) => {
    if (dirty) unsaved.current.add(field);
    else unsaved.current.delete(field);
  }, []);
  const hasUnsaved = useCallback(() => unsaved.current.size > 0, []);

  useEffect(() => {
    let current = true;
    setFailed(false);
    api
      .get<NotePage>(base)
      .then((page) => {
        if (!current) return;
        // A note added while this was on its way stays.
        const loaded = new Set(page.notes.map((note) => note.id));
        setNotes((shown) => [
          ...(shown ?? []).filter((note) => !loaded.has(note.id)),
          ...page.notes,
        ]);
        setNext(page.next);
      })
      .catch((error: unknown) => {
        if (!current) return;
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 401) onSessionEnded();
        else if (status === 404) onGone();
        else setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [base, attempt, onSessionEnded, onGone]);

  useEffect(() => {
    const first = firstOlder.current;
    if (first === undefined) return;
    firstOlder.current = undefined;
    list.current?.querySelector<HTMLElement>(`[data-note="${first}"]`)?.focus();
  }, [notes]);

  /** What a refused change says, or nothing when the page itself has to change. */
  function problemOf(error: unknown): Problem | undefined {
    if (!(error instanceof ApiError)) return 'failed';
    if (error.status === 401) {
      onSessionEnded();
      return undefined;
    }
    if (error.code === 'CUSTOMER_ARCHIVED') return 'archived';
    return error.status === 404 ? 'gone' : 'failed';
  }

  async function showOlder(): Promise<void> {
    if (next === null || older === 'loading') return;
    setOlder('loading');
    try {
      const page = await api.get<NotePage>(`${base}?before=${encodeURIComponent(next)}`);
      firstOlder.current = page.notes[0]?.id;
      setNotes((shown) => [...(shown ?? []), ...page.notes]);
      setNext(page.next);
      setOlder('idle');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      else setOlder('failed');
    }
  }

  async function add(body: string): Promise<Problem | undefined> {
    try {
      const note = await api.post<Note>(base, { body } satisfies NoteInput);
      setNotes((shown) => [note, ...(shown ?? [])]);
      setSaid(t('customers.notes.wasAdded'));
      return undefined;
    } catch (error) {
      const problem = problemOf(error);
      // There's no note to be gone yet, so it's the customer.
      if (problem !== 'gone') return problem;
      onGone();
      return undefined;
    }
  }

  async function save(note: Note, body: string): Promise<Problem | undefined> {
    try {
      const saved = await api.put<Note>(`${base}/${note.id}`, { body } satisfies NoteInput);
      setNotes((shown) => shown?.map((one) => (one.id === saved.id ? saved : one)));
      setSaid(t('customers.notes.wasSaved'));
      return undefined;
    } catch (error) {
      return problemOf(error);
    }
  }

  async function remove(note: Note): Promise<Problem | undefined> {
    try {
      await api.delete(`${base}/${note.id}`);
    } catch (error) {
      const problem = problemOf(error);
      // Someone else deleted it first, which is what was asked for.
      if (problem !== 'gone') return problem;
    }
    markUnsaved(note.id, false);
    title.current?.focus();
    setNotes((shown) => shown?.filter((one) => one.id !== note.id));
    setSaid(t('customers.notes.wasDeleted'));
    return undefined;
  }

  return (
    <section className="card members-card customer-notes" aria-labelledby={`${id}-title`}>
      <UnsavedChanges unsaved={hasUnsaved} />
      <h3 ref={title} id={`${id}-title`} tabIndex={-1} className="members-card-title">
        {t('customers.notes.title')}
      </h3>
      <p className="visually-hidden" role="status">
        {said}
      </p>

      {/* Hidden, like a note being changed: what was typed is still there once they're restored. */}
      <div hidden={archived}>
        <NoteForm
          field="new"
          label={t('customers.notes.newLabel')}
          submitLabel={t('customers.notes.add')}
          busyLabel={t('customers.notes.adding')}
          submit={add}
          onUnsaved={markUnsaved}
        />
      </div>

      {notes === undefined && !failed && (
        <p className="members-empty" role="status">
          {t('customers.notes.loading')}
        </p>
      )}
      {failed && (
        <div className="customer-notes-failed">
          <p className="form-alert" role="alert">
            {t('customers.notes.failed')}
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => setAttempt((count) => count + 1)}
          >
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      )}
      {notes?.length === 0 && (
        <p className="members-empty">
          {archived ? t('customers.notes.emptyArchived') : t('customers.notes.empty')}
        </p>
      )}
      {notes !== undefined && notes.length > 0 && (
        <ul ref={list} className="note-list">
          {notes.map((note) => (
            <NoteItem
              key={note.id}
              note={note}
              canEdit={!archived && note.mine}
              canDelete={!archived && (note.mine || canManage)}
              save={(body) => save(note, body)}
              remove={() => remove(note)}
              onUnsaved={markUnsaved}
            />
          ))}
        </ul>
      )}
      {older === 'failed' && (
        <p className="form-alert note-older-failed" role="alert">
          {t('customers.notes.olderFailed')}
        </p>
      )}
      {next !== null && (
        <div className="button-row">
          <button
            type="button"
            className="button-secondary"
            aria-disabled={older === 'loading' || undefined}
            onClick={() => void showOlder()}
          >
            {older === 'loading' ? t('customers.notes.loadingOlder') : t('customers.notes.older')}
          </button>
        </div>
      )}
    </section>
  );
}

interface NoteItemProps {
  note: Note;
  canEdit: boolean;
  canDelete: boolean;
  save: (body: string) => Promise<Problem | undefined>;
  remove: () => Promise<Problem | undefined>;
  onUnsaved: (field: string, dirty: boolean) => void;
}

function NoteItem({ note, canEdit, canDelete, save, remove, onUnsaved }: NoteItemProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const [mode, setMode] = useState<'read' | 'edit' | 'delete'>('read');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>();
  const question = useRef<HTMLParagraphElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const before = useRef(mode);

  // The question takes the focus, and closing it, or the field, gives it back to its button.
  useEffect(() => {
    const was = before.current;
    before.current = mode;
    if (mode === 'delete') question.current?.focus();
    if (mode !== 'read') return;
    if (was === 'edit') editButton.current?.focus();
    if (was === 'delete') deleteButton.current?.focus();
  }, [mode]);

  const format = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  const written = format.format(new Date(note.createdAt));

  async function confirmed(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setProblem(await remove());
    setBusy(false);
  }

  return (
    <li className="note" data-note={note.id} tabIndex={-1}>
      <div className="note-header">
        <p className="note-by">
          <span className="note-author">
            {note.author === null ? t('customers.notes.former') : <bdi>{note.author}</bdi>}
          </span>
          <time dateTime={note.createdAt}>{written}</time>
          {note.editedAt !== null && (
            <span>
              {t('customers.notes.edited', { date: format.format(new Date(note.editedAt)) })}
            </span>
          )}
        </p>
        {mode === 'read' && (canEdit || canDelete) && (
          <div className="note-actions">
            {canEdit && (
              <IconButton
                ref={editButton}
                label={t('customers.notes.edit', { date: written })}
                onClick={() => setMode('edit')}
              >
                <Pencil className="button-icon" aria-hidden="true" />
              </IconButton>
            )}
            {canDelete && (
              <IconButton
                ref={deleteButton}
                label={t('customers.notes.delete', { date: written })}
                onClick={() => setMode('delete')}
              >
                <Trash2 className="button-icon" aria-hidden="true" />
              </IconButton>
            )}
          </div>
        )}
      </div>
      {mode === 'edit' && (
        <div hidden={!canEdit}>
          <NoteForm
            field={note.id}
            label={t('customers.notes.editLabel')}
            start={note.body}
            submitLabel={t('customers.form.save')}
            busyLabel={t('customers.form.saving')}
            submit={save}
            onUnsaved={onUnsaved}
            onClose={() => setMode('read')}
          />
        </div>
      )}
      {(mode !== 'edit' || !canEdit) && (
        <p className="note-body" dir="auto">
          {note.body}
        </p>
      )}
      {mode === 'delete' && canDelete && (
        <div className="note-question">
          <p ref={question} tabIndex={-1}>
            {t('customers.notes.deleteQuestion')}
          </p>
          {problem !== undefined && (
            <p className="field-error" role="alert">
              {t(`customers.notes.problem.${problem}`)}
            </p>
          )}
          <div className="button-row">
            <button
              type="button"
              className="button-primary button-danger"
              aria-busy={busy}
              onClick={() => void confirmed()}
            >
              {busy ? t('customers.notes.deleting') : t('customers.notes.deleteConfirm')}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setProblem(undefined);
                setMode('read');
              }}
            >
              {t('customers.form.cancel')}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

interface NoteFormProps {
  /** Which field this is, for the question on leaving. */
  field: string;
  label: string;
  /** The text to change; a new note starts empty. */
  start?: string;
  submitLabel: string;
  busyLabel: string;
  submit: (body: string) => Promise<Problem | undefined>;
  onUnsaved: (field: string, dirty: boolean) => void;
  /** Changing a note can be cancelled, and closes once it's saved. A new note's field stays. */
  onClose?: () => void;
}

type Wrong = 'required' | 'tooLong' | 'unusable';

/** What's wrong with the text, by the same rules as the server's. */
function wrongWith(text: string): Wrong | undefined {
  const result = noteBody.safeParse({ body: text });
  if (result.success) return undefined;
  const code = result.error.issues[0]?.code;
  if (code === 'too_small') return 'required';
  return code === 'too_big' ? 'tooLong' : 'unusable';
}

function NoteForm({
  field,
  label,
  start = '',
  submitLabel,
  busyLabel,
  submit,
  onUnsaved,
  onClose,
}: NoteFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const [text, setText] = useState(start);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>();
  const area = useRef<HTMLTextAreaElement>(null);
  const editing = onClose !== undefined;

  // Opened to change a note: the cursor goes to the end of the text.
  useEffect(() => {
    if (!editing) return;
    const { current } = area;
    current?.focus();
    current?.setSelectionRange(current.value.length, current.value.length);
  }, [editing]);

  const dirty = text.trim() !== start.trim();
  useEffect(() => {
    onUnsaved(field, dirty);
    return () => onUnsaved(field, false);
  }, [field, dirty, onUnsaved]);

  const wrong = wrongWith(text);
  // Too long shows at once. An empty field isn't a mistake until it's sent.
  const shown = tried || wrong === 'tooLong' ? wrong : undefined;
  const { length } = text.trim();
  const number = new Intl.NumberFormat(language);
  const counts = { length: number.format(length), max: number.format(maxNoteLength) };

  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setProblem(undefined);
    if (wrong !== undefined) {
      setTried(true);
      area.current?.focus();
      return;
    }
    setTried(false);
    if (editing && !dirty) {
      onClose();
      return;
    }
    setBusy(true);
    const refused = await submit(text);
    setBusy(false);
    setProblem(refused);
    if (refused !== undefined) return;
    if (editing) onClose();
    else setText('');
  }

  return (
    <form className="note-form" noValidate onSubmit={(event) => void send(event)}>
      <div className="field">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        <textarea
          ref={area}
          id={id}
          className="input note-field"
          dir="auto"
          rows={3}
          readOnly={busy}
          value={text}
          aria-invalid={shown !== undefined}
          aria-describedby={describedBy(id, true, shown !== undefined)}
          onChange={(event) => setText(event.target.value)}
        />
        <Messages
          id={id}
          hint={
            <>
              {t('customers.notes.hint')}
              {length >= nearlyFull && shown === undefined && (
                <span className="note-length">{t('customers.notes.length', counts)}</span>
              )}
            </>
          }
          error={shown === undefined ? undefined : t(`customers.notes.${shown}`, counts)}
        />
      </div>
      {problem !== undefined && (
        <p className="field-error note-problem" role="alert">
          {t(`customers.notes.problem.${problem}`)}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button-primary" aria-busy={busy}>
          {busy ? busyLabel : submitLabel}
        </button>
        {editing && (
          <button type="button" className="button-secondary" onClick={onClose}>
            {t('customers.form.cancel')}
          </button>
        )}
      </div>
    </form>
  );
}

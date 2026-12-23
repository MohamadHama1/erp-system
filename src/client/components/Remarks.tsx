// What people write under something, such as the notes on a customer (SPEC-customers §6, T33) and the
// comments on a task (SPEC-tasks §8, T41): everyone who can open it writes, the author changes their
// own, and the author, an Owner or a Manager deletes one after a question. In something archived they
// can only be read. The server checks all of it again (ADM-1).
// - A text is shown as text, with its line breaks, each line in its own direction, and its links
//   aren't links: anyone in the company can write one.
// - The field never cuts a pasted text short: it says how long the text is, and what to do.
// - Leaving with a half-written one asks first.
// - Notes have the newest on top, under the field. Comments read like a conversation: the oldest on
//   top, with the earlier ones above it and the field at the end.
import { Pencil, Trash2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  maxRemarkLength,
  remarkBody,
  type Remark,
  type RemarkInput,
} from '../../shared/remarks.ts';
import { ApiError, api } from '../lib/api.ts';
import { usePreferences } from '../lib/PreferencesProvider.tsx';
import { withNewest, withOlder, type RemarkList } from './remark-list.ts';
import { describedBy, Messages } from './ui/fields.tsx';
import { IconButton } from './ui/icon-button.tsx';
import { UnsavedChanges } from './ui/UnsavedChanges.tsx';

/** From here on the field says how long the text is. */
const nearlyFull = maxRemarkLength * 0.9;

type Problem = 'failed' | 'archived' | 'gone';

/** Where the texts are, which have the same names for each kind. */
type RemarkTexts = 'customers.notes' | 'tasks.comments';

interface RemarksProps {
  of: RemarkTexts;
  /** Which end is on top. */
  first: 'newest' | 'oldest';
  /** Their API address. */
  path: string;
  /** A page of them, the newest first: the newest of all, or those before this one. */
  load: (path: string, before?: string) => Promise<RemarkList>;
  /** Loads the newest again when this changes. */
  refresh?: string;
  archived: boolean;
  /** What the server calls that, when it happened meanwhile. */
  archivedCode: 'CUSTOMER_ARCHIVED' | 'PROJECT_ARCHIVED';
  /** Whether the reader may delete anyone's. */
  canManage: boolean;
  /** Who can read it, and what to leave out. */
  hint: string;
  /** Set once what they're under is deleted: there's nothing left to save a half-written one to. */
  letGo?: RefObject<boolean>;
  onSessionEnded: () => void;
  /** What they're under was deleted meanwhile, or is out of reach. */
  onGone: () => void;
}

export function Remarks({
  of,
  first,
  path,
  load,
  refresh,
  archived,
  archivedCode,
  canManage,
  hint,
  letGo,
  onSessionEnded,
  onGone,
}: RemarksProps) {
  const { t } = useTranslation();
  const id = useId();
  const [list, setList] = useState<RemarkList | undefined>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');
  /** For screen readers: the list itself shows everyone else what happened. */
  const [said, setSaid] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  // The first of the older ones just shown takes the focus: the button may be gone.
  const firstOlder = useRef<string | undefined>(undefined);
  const items = useRef<HTMLUListElement>(null);
  /** What's shown at this moment, for an answer that arrives later. */
  const shown = useRef<RemarkList | undefined>(undefined);
  const loaded = useRef(false);
  /** The fields with text that isn't saved: "new", or the ID of the one being changed. */
  const unsaved = useRef(new Set<string>());
  const markUnsaved = useCallback((field: string, dirty: boolean) => {
    if (dirty) unsaved.current.add(field);
    else unsaved.current.delete(field);
  }, []);
  const hasUnsaved = useCallback(
    () => letGo?.current !== true && unsaved.current.size > 0,
    [letGo],
  );

  // Before the effect that loads, which needs what's shown by then.
  useEffect(() => {
    shown.current = list;
    const next = firstOlder.current;
    if (next === undefined) return;
    firstOlder.current = undefined;
    items.current?.querySelector<HTMLElement>(`[data-remark="${next}"]`)?.focus();
  }, [list]);

  // The newest: at first, and again after adding one, so what others wrote meanwhile is there too.
  // That second time it says nothing when it fails, and it leaves the list alone while someone is
  // changing one of them: it could take the text away with it.
  useEffect(() => {
    let current = true;
    const known = new Set(shown.current?.items.map((one) => one.id));
    load(path)
      .then((page) => {
        if (!current) return;
        if (loaded.current && [...unsaved.current].some((field) => field !== 'new')) return;
        loaded.current = true;
        setFailed(false);
        setList((now) => withNewest(now, page, known));
      })
      .catch((error: unknown) => {
        if (!current) return;
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 401) onSessionEnded();
        else if (status === 404) onGone();
        else if (!loaded.current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [load, path, attempt, refresh, onSessionEnded, onGone]);

  /** What a refused change says, or nothing when the page itself has to change. */
  function problemOf(error: unknown): Problem | undefined {
    if (!(error instanceof ApiError)) return 'failed';
    if (error.status === 401) {
      onSessionEnded();
      return undefined;
    }
    if (error.code === archivedCode) return 'archived';
    return error.status === 404 ? 'gone' : 'failed';
  }

  async function showOlder(): Promise<void> {
    const next = list?.next ?? null;
    if (next === null || older === 'loading') return;
    setOlder('loading');
    try {
      const page = await load(path, next);
      firstOlder.current = page.items.at(first === 'newest' ? 0 : -1)?.id;
      setList((now) => withOlder(now, page, next));
      setOlder('idle');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      else if (error instanceof ApiError && error.status === 404) onGone();
      else setOlder('failed');
    }
  }

  /** Changes the ones that are shown. */
  const change = (work: (items: readonly Remark[]) => readonly Remark[]) =>
    setList((now) => ({ items: work(now?.items ?? []), next: now?.next ?? null }));

  async function add(body: string): Promise<Problem | undefined> {
    try {
      const added = await api.post<Remark>(path, { body } satisfies RemarkInput);
      change((all) => [added, ...all]);
      setAttempt((count) => count + 1);
      setSaid(t(`${of}.wasAdded`));
      return undefined;
    } catch (error) {
      const problem = problemOf(error);
      // There's nothing of its own to be gone yet, so it's what it would be under.
      if (problem !== 'gone') return problem;
      onGone();
      return undefined;
    }
  }

  async function save(remark: Remark, body: string): Promise<Problem | undefined> {
    try {
      const saved = await api.put<Remark>(`${path}/${remark.id}`, { body } satisfies RemarkInput);
      change((all) => all.map((one) => (one.id === saved.id ? saved : one)));
      setSaid(t(`${of}.wasSaved`));
      return undefined;
    } catch (error) {
      return problemOf(error);
    }
  }

  async function remove(remark: Remark): Promise<Problem | undefined> {
    try {
      await api.delete(`${path}/${remark.id}`);
    } catch (error) {
      const problem = problemOf(error);
      // Someone else deleted it first, which is what was asked for.
      if (problem !== 'gone') return problem;
    }
    markUnsaved(remark.id, false);
    title.current?.focus();
    change((all) => all.filter((one) => one.id !== remark.id));
    setSaid(t(`${of}.wasDeleted`));
    return undefined;
  }

  // Hidden, like one being changed: what was typed is still there once it's restored.
  const field = (
    <div hidden={archived}>
      <RemarkForm
        of={of}
        hint={hint}
        field="new"
        label={t(`${of}.newLabel`)}
        submitLabel={t(`${of}.add`)}
        busyLabel={t(`${of}.adding`)}
        submit={add}
        onUnsaved={markUnsaved}
      />
    </div>
  );
  const others = (
    <>
      {older === 'failed' && (
        <p className="form-alert note-older-failed" role="alert">
          {t(`${of}.olderFailed`)}
        </p>
      )}
      {list !== undefined && list.next !== null && (
        <div className="button-row">
          <button
            type="button"
            className="button-secondary"
            aria-disabled={older === 'loading' || undefined}
            onClick={() => void showOlder()}
          >
            {older === 'loading' ? t(`${of}.loadingOlder`) : t(`${of}.older`)}
          </button>
        </div>
      )}
    </>
  );
  const all = list?.items ?? [];

  return (
    <section className="card members-card remarks" aria-labelledby={`${id}-title`}>
      <UnsavedChanges unsaved={hasUnsaved} />
      <h3 ref={title} id={`${id}-title`} tabIndex={-1} className="members-card-title">
        {t(`${of}.title`)}
      </h3>
      <p className="visually-hidden" role="status">
        {said}
      </p>

      {first === 'newest' ? field : others}
      {list === undefined && !failed && (
        <p className="members-empty" role="status">
          {t(`${of}.loading`)}
        </p>
      )}
      {failed && (
        <div className="remarks-failed">
          <p className="form-alert" role="alert">
            {t(`${of}.failed`)}
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setFailed(false);
              setAttempt((count) => count + 1);
            }}
          >
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      )}
      {list !== undefined && all.length === 0 && (
        <p className="members-empty">{archived ? t(`${of}.emptyArchived`) : t(`${of}.empty`)}</p>
      )}
      {all.length > 0 && (
        <ul ref={items} className="note-list">
          {(first === 'newest' ? all : all.toReversed()).map((remark) => (
            <RemarkItem
              key={remark.id}
              of={of}
              hint={hint}
              remark={remark}
              canEdit={!archived && remark.mine}
              canDelete={!archived && (remark.mine || canManage)}
              save={(body) => save(remark, body)}
              remove={() => remove(remark)}
              onUnsaved={markUnsaved}
            />
          ))}
        </ul>
      )}
      {first === 'newest' ? others : field}
    </section>
  );
}

interface RemarkItemProps {
  of: RemarkTexts;
  hint: string;
  remark: Remark;
  canEdit: boolean;
  canDelete: boolean;
  save: (body: string) => Promise<Problem | undefined>;
  remove: () => Promise<Problem | undefined>;
  onUnsaved: (field: string, dirty: boolean) => void;
}

function RemarkItem({
  of,
  hint,
  remark,
  canEdit,
  canDelete,
  save,
  remove,
  onUnsaved,
}: RemarkItemProps) {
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
  const written = format.format(new Date(remark.createdAt));

  async function confirmed(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setProblem(await remove());
    setBusy(false);
  }

  return (
    <li className="note" data-remark={remark.id} tabIndex={-1}>
      <div className="note-header">
        <p className="note-by">
          <span className="note-author">
            {remark.author === null ? t(`${of}.former`) : <bdi>{remark.author}</bdi>}
          </span>
          <time dateTime={remark.createdAt}>{written}</time>
          {remark.editedAt !== null && (
            <span>{t(`${of}.edited`, { date: format.format(new Date(remark.editedAt)) })}</span>
          )}
        </p>
        {mode === 'read' && (canEdit || canDelete) && (
          <div className="note-actions">
            {canEdit && (
              <IconButton
                ref={editButton}
                label={t(`${of}.edit`, { date: written })}
                onClick={() => setMode('edit')}
              >
                <Pencil className="button-icon" aria-hidden="true" />
              </IconButton>
            )}
            {canDelete && (
              <IconButton
                ref={deleteButton}
                label={t(`${of}.delete`, { date: written })}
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
          <RemarkForm
            of={of}
            hint={hint}
            field={remark.id}
            label={t(`${of}.editLabel`)}
            start={remark.body}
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
          {remark.body}
        </p>
      )}
      {mode === 'delete' && canDelete && (
        <div className="note-question">
          <p ref={question} tabIndex={-1}>
            {t(`${of}.deleteQuestion`)}
          </p>
          {problem !== undefined && (
            <p className="field-error" role="alert">
              {t(`${of}.problem.${problem}`)}
            </p>
          )}
          <div className="button-row">
            <button
              type="button"
              className="button-primary button-danger"
              aria-busy={busy}
              onClick={() => void confirmed()}
            >
              {busy ? t(`${of}.deleting`) : t(`${of}.deleteConfirm`)}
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

interface RemarkFormProps {
  of: RemarkTexts;
  /** Who can read it, and what to leave out. */
  hint: string;
  /** Which field this is, for the question on leaving. */
  field: string;
  label: string;
  /** The text to change; a new one starts empty. */
  start?: string;
  submitLabel: string;
  busyLabel: string;
  submit: (body: string) => Promise<Problem | undefined>;
  onUnsaved: (field: string, dirty: boolean) => void;
  /** Changing one can be cancelled, and closes once it's saved. The field for a new one stays. */
  onClose?: () => void;
}

type Wrong = 'required' | 'tooLong' | 'unusable';

/** What's wrong with the text, by the same rules as the server's. */
function wrongWith(text: string): Wrong | undefined {
  const result = remarkBody.safeParse({ body: text });
  if (result.success) return undefined;
  const code = result.error.issues[0]?.code;
  if (code === 'too_small') return 'required';
  return code === 'too_big' ? 'tooLong' : 'unusable';
}

function RemarkForm({
  of,
  hint,
  field,
  label,
  start = '',
  submitLabel,
  busyLabel,
  submit,
  onUnsaved,
  onClose,
}: RemarkFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const [text, setText] = useState(start);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>();
  const area = useRef<HTMLTextAreaElement>(null);
  const editing = onClose !== undefined;

  // Opened to change one: the cursor goes to the end of the text.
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
  const counts = { length: number.format(length), max: number.format(maxRemarkLength) };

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
              {hint}
              {length >= nearlyFull && shown === undefined && (
                <span className="note-length">{t(`${of}.length`, counts)}</span>
              )}
            </>
          }
          error={shown === undefined ? undefined : t(`${of}.${shown}`, counts)}
        />
      </div>
      {problem !== undefined && (
        <p className="field-error note-problem" role="alert">
          {t(`${of}.problem.${problem}`)}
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

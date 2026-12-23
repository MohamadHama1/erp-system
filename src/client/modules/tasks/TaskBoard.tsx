// The tasks as a board (SPEC-tasks §7, T40): a column for each status, with the list's filters and
// order. Cards move by dragging, by keyboard (BoardDragging.tsx) and through their menu
// (TaskCard.tsx), and all three end in move() here.
// - A card moves at once. If the server refuses, it goes back and a message says why, and where
//   someone else was first, the board is fetched again.
// - Moves of one card go one after the other, and each starts from what the server last had. The last
//   one's answer is what counts.
// - On a phone there's room for one column, with the three as tabs above it.
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import {
  taskStatuses,
  type Task,
  type TaskListItem,
  type TaskPage,
  type TaskStatus,
  type TaskStatusChange,
} from '../../../shared/tasks/task.ts';
import { useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useMedia } from '../../lib/use-media.ts';
import {
  columnBeside,
  filled,
  itemOf,
  movedTo,
  pagesAfter,
  placed,
  refilled,
  type Board,
} from './board.ts';
import { BoardDragging, useDropColumn } from './BoardDragging.tsx';
import { taskHref } from './paths.ts';
import { CarriedCard, TaskCard } from './TaskCard.tsx';
import { NoTasks, TasksFailed, TasksLoading, TaskTotal, type TasksShown } from './TaskStates.tsx';
import { statusIcons } from './TaskTags.tsx';
import { askFor, columnOnPhone } from './task-view.ts';

/** How long a phone says that a card moved, as it's out of sight then. */
const sayFor = 6000;

/** A card on its way: what the server last had, and how many moves it hasn't answered. */
interface Moving {
  saved: TaskListItem;
  /** Where in its column that was, until the server has moved it. */
  at?: number | undefined;
  waiting: number;
  answered: Promise<void>;
}

type Refusal = { why: 'failed' | 'meanwhile' | 'gone' | 'archived'; title: string };

function whyOf(error: unknown): Refusal['why'] {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.status === 404) return 'gone';
  if (error.code === 'PROJECT_ARCHIVED') return 'archived';
  return error.status === 409 ? 'meanwhile' : 'failed';
}

interface TaskBoardProps extends TasksShown {
  readOnly: boolean;
  /** A card has moved, or turned out not to be as it was here. */
  onChanged: () => void;
}

export default function TaskBoard({ readOnly, onChanged, ...shown }: TaskBoardProps) {
  const { view, inProject, opened, show } = shown;
  const { t } = useTranslation();
  const { language, direction } = usePreferences();
  const { workspace = '' } = useParams();
  const wide = useMedia('(min-width: 768px)');
  const id = useId();
  const base = `/api/c/${encodeURIComponent(workspace)}/tasks`;
  const { assignee, project, due } = view;

  /** The cards whose moves the server hasn't answered yet, and how many moves there have been. */
  const moving = useRef(new Map<string, Moving>());
  const moves = useRef(0);
  /** What the server has now. An answer from before a move would put the card back, so it waits. */
  const settled = useCallback(async <T,>(ask: () => Promise<T>): Promise<T> => {
    for (;;) {
      await Promise.all([...moving.current.values()].map(({ answered }) => answered));
      const before = moves.current;
      const found = await ask();
      if (moves.current === before) return found;
    }
  }, []);
  const fetchPage = useCallback(
    (status: TaskStatus, page: number) =>
      api.get<TaskPage>(`${base}?${askFor({ assignee, project, due, status, page })}`),
    [base, assignee, project, due],
  );
  const fetchBoard = useCallback(
    () =>
      settled(async (): Promise<Board> => {
        const [todo, in_progress, done] = await Promise.all([
          fetchPage('todo', 1),
          fetchPage('in_progress', 1),
          fetchPage('done', 1),
        ]);
        return {
          todo: filled(undefined, [todo]),
          in_progress: filled(undefined, [in_progress]),
          done: filled(undefined, [done]),
        };
      }),
    [settled, fetchPage],
  );
  const {
    load,
    data: board,
    update,
    retry,
    sessionEnded,
  } = useLoaded<Board>(fetchBoard, { keep: true });

  /** The board as it's drawn, for what comes back later: it may have changed by then. */
  const drawn = useRef({ board, fetchPage });
  useEffect(() => {
    drawn.current = { board, fetchPage };
  }, [board, fetchPage]);

  const [said, setSaid] = useState('');
  const [refusal, setRefusal] = useState<Refusal | undefined>();
  const [filling, setFilling] = useState<TaskStatus | undefined>();
  const [unfilled, setUnfilled] = useState<TaskStatus | undefined>();
  /** What gets the focus once the board is drawn again. A card in another column is a new element. */
  const focusNext = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (focusNext.current === undefined) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = undefined;
  });
  useEffect(() => {
    if (said === '') return;
    const timer = setTimeout(() => setSaid(''), sayFor);
    return () => clearTimeout(timer);
  }, [said]);

  const idsOf = (taskId: string) => ({
    link: `${id}-open-${taskId}`,
    menu: `${id}-move-${taskId}`,
  });

  /** Draws a task where it belongs now. If it had the focus, it keeps it. */
  function place(task: TaskListItem, at?: number): void {
    const focused = document.activeElement?.id ?? '';
    if (Object.values(idsOf(task.id)).includes(focused)) focusNext.current = focused;
    update((now) => placed(now, task, at));
  }

  function move(task: TaskListItem, to: TaskStatus): void {
    moves.current += 1;
    setRefusal(undefined);
    setSaid('');
    place(movedTo(task, to, new Date().toISOString()));
    const card = moving.current.get(task.id) ?? {
      saved: task,
      at: board?.[task.status].items.findIndex((one) => one.id === task.id),
      waiting: 0,
      answered: Promise.resolve(),
    };
    moving.current.set(task.id, card);
    card.waiting += 1;
    card.answered = card.answered.then(() => save(card, to));
  }

  async function save(card: Moving, to: TaskStatus): Promise<void> {
    const { id: taskId, status: from } = card.saved;
    let refusedWith: unknown;
    try {
      if (from !== to) {
        const change: TaskStatusChange = { from, to };
        card.saved = itemOf(
          await api.post<Task>(`${base}/${encodeURIComponent(taskId)}/status`, change),
        );
        card.at = undefined;
      }
    } catch (error) {
      refusedWith = error;
    }
    card.waiting -= 1;
    if (card.waiting > 0) return;
    moving.current.delete(taskId);
    if (refusedWith !== undefined) return refused(refusedWith, card);
    place(card.saved, card.at);
    onChanged();
  }

  function refused(error: unknown, { saved: task, at }: Moving): void {
    if (error instanceof ApiError && error.status === 401) return sessionEnded();
    const why = whyOf(error);
    place(task, at);
    setSaid('');
    setRefusal({ why, title: task.title });
    if (why === 'failed') return;
    // Someone else was first, so the board becomes as they left it. The card may be elsewhere then,
    // or gone, so if it had the focus, the message has it now.
    if (focusNext.current !== undefined) focusNext.current = `${id}-refusal`;
    retry();
    onChanged();
  }

  /** Through the card's menu, which goes with it. On a phone the card goes out of sight. */
  function moveByMenu(task: TaskListItem, to: TaskStatus): void {
    move(task, to);
    setSaid(t('tasks.board.moved', { title: task.title, status: t(`tasks.statuses.${to}`) }));
    if (wide) {
      focusNext.current = idsOf(task.id).menu;
    } else {
      const items = board?.[task.status].items ?? [];
      const at = items.findIndex((one) => one.id === task.id);
      const beside = items[at + 1] ?? items[at - 1];
      focusNext.current = beside === undefined ? `${id}-tab-${task.status}` : idsOf(beside.id).menu;
    }
  }

  async function showMore(status: TaskStatus): Promise<void> {
    if (filling !== undefined) return;
    setUnfilled(undefined);
    setFilling(status);
    const shownNow = () => drawn.current.board?.[status] ?? filled(undefined, []);
    try {
      const pages = await settled(() =>
        Promise.all(pagesAfter(shownNow()).map((page) => fetchPage(status, page))),
      );
      // Other filters were chosen in the meantime.
      if (drawn.current.fetchPage !== fetchPage) return;
      // The button may have gone, and what it was pressed for is here now.
      const known = new Set(shownNow().items.map((task) => task.id));
      const next = pages.flatMap(({ items }) => items).find((task) => !known.has(task.id));
      // Without one, others have changed the list so much that it's best asked for anew.
      if (next === undefined) return retry();
      focusNext.current = idsOf(next.id).link;
      update((now) => refilled(now, status, filled(now[status], pages)));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return sessionEnded();
      setUnfilled(status);
    } finally {
      setFilling(undefined);
    }
  }

  if (load === 'failed' || load === 'gone') return <TasksFailed retry={retry} />;
  if (board === undefined) return <TasksLoading />;
  const total = taskStatuses.reduce((sum, status) => sum + board[status].total, 0);
  const number = new Intl.NumberFormat(language);
  const inSight = columnOnPhone(view);

  const column = (status: TaskStatus) => (
    <>
      {board[status].items.length === 0 ? (
        <p className="board-empty">{t('tasks.board.empty')}</p>
      ) : (
        <ul className="board-cards" role="list">
          {board[status].items.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              href={taskHref(workspace, task.id)}
              state={opened}
              withProject={!inProject}
              ids={idsOf(task.id)}
              {...(readOnly ? {} : { onMove: (to: TaskStatus) => moveByMenu(task, to) })}
            />
          ))}
        </ul>
      )}
      {board[status].items.length < board[status].total && (
        <div className="board-more">
          <p className="log-summary">
            {t('tasks.board.shown', {
              shown: number.format(board[status].items.length),
              total: number.format(board[status].total),
            })}
          </p>
          <button
            type="button"
            className="button-secondary"
            aria-busy={filling === status}
            aria-label={t('tasks.board.moreOf', { status: t(`tasks.statuses.${status}`) })}
            onClick={() => void showMore(status)}
          >
            {t('tasks.board.more')}
          </button>
          {unfilled === status && (
            <p className="field-error" role="alert">
              {t('tasks.board.moreFailed')}
            </p>
          )}
        </div>
      )}
    </>
  );

  function turnTab(event: KeyboardEvent): void {
    const next = columnBeside(inSight, event.key, direction);
    if (next === inSight) return;
    event.preventDefault();
    focusNext.current = `${id}-tab-${next}`;
    show({ ...view, status: next });
  }

  const columns = (
    <div className="board">
      {taskStatuses.map((status) => (
        <BoardColumn
          key={status}
          status={status}
          heading={inProject ? 'h4' : 'h2'}
          total={number.format(board[status].total)}
        >
          {column(status)}
        </BoardColumn>
      ))}
    </div>
  );
  const tabs = (
    <>
      <div
        className="segmented board-tabs"
        role="tablist"
        aria-label={t('tasks.fields.status')}
        onKeyDown={turnTab}
      >
        {taskStatuses.map((status) => (
          <button
            key={status}
            id={`${id}-tab-${status}`}
            type="button"
            role="tab"
            className="segment"
            aria-selected={status === inSight}
            aria-controls={`${id}-panel`}
            tabIndex={status === inSight ? 0 : -1}
            onClick={() => show({ ...view, status })}
          >
            {t(`tasks.statuses.${status}`)}{' '}
            <span className="board-count">{number.format(board[status].total)}</span>
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${inSight}`}>
        {column(inSight)}
      </div>
    </>
  );

  function content() {
    if (total === 0) return load === 'loading' ? null : <NoTasks {...shown} />;
    if (!wide) return tabs;
    if (readOnly) return columns;
    return (
      <BoardDragging
        onDrop={move}
        carried={(task) => <CarriedCard task={task} withProject={!inProject} />}
      >
        {columns}
      </BoardDragging>
    );
  }

  return (
    <section
      className="customers-results"
      aria-label={t('tasks.board.label')}
      aria-busy={load === 'loading'}
    >
      <TaskTotal total={load === 'ready' ? total : undefined} />
      {content()}
      <p className="board-said form-notice" role="status">
        {said}
      </p>
      {refusal !== undefined && (
        <p id={`${id}-refusal`} tabIndex={-1} className="board-refusal form-alert" role="alert">
          {t(`tasks.board.${refusal.why}`, { title: refusal.title })}
        </p>
      )}
    </section>
  );
}

interface BoardColumnProps {
  status: TaskStatus;
  /** One below the heading it's under: the page's title, or the project's "Tasks". */
  heading: 'h2' | 'h4';
  total: string;
  children: ReactNode;
}

function BoardColumn({ status, heading: Heading, total, children }: BoardColumnProps) {
  const { t } = useTranslation();
  const id = useId();
  const { ref, over } = useDropColumn(status);
  const Icon = statusIcons[status];
  return (
    <section ref={ref} className="board-column" aria-labelledby={id} data-over={over || undefined}>
      <div className="board-column-top">
        <Heading id={id} className="board-column-title">
          <Icon className="segment-icon" aria-hidden="true" />
          {t(`tasks.statuses.${status}`)}
        </Heading>
        <p className="board-count">
          <span className="visually-hidden">{t('tasks.list.total', { total })}</span>
          <span aria-hidden="true">{total}</span>
        </p>
      </div>
      {children}
    </section>
  );
}

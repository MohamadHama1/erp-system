// Dragging cards from column to column (SPEC-tasks §7, T40), with the mouse, a finger or the
// keyboard. This is the only file that knows @dnd-kit/core: without it around the board, the cards
// and columns are the same, and move through their menu.
// - A finger holds a card a moment before it moves, so a swipe over the board still scrolls the page.
// - A card has no place of its own within a column (§6 decides that), so a move is only ever to
//   another column: up and down do nothing.
// - The library sets its styles through the DOM, which the CSP allows. It adds no <style> tags.
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Active,
  type CollisionDetection,
  type KeyboardCodes,
  type KeyboardCoordinateGetter,
  type Over,
} from '@dnd-kit/core';
import { useMemo, useRef, useState, type KeyboardEventHandler, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TaskListItem, TaskStatus } from '../../../shared/tasks/task.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import type { Direction } from '../../lib/preferences.ts';
import { useMedia } from '../../lib/use-media.ts';
import { columnBeside } from './board.ts';

/** A click that slips a little still opens the task. */
const mouse = { activationConstraint: { distance: 6 } };
const finger = { activationConstraint: { delay: 250, tolerance: 8 } };
const keys: KeyboardCodes = {
  start: ['Space'],
  end: ['Space', 'Enter'],
  // Tab would leave the card behind in mid-air.
  cancel: ['Escape', 'Tab'],
};
/** The room between two columns belongs to the nearer one, and what's further out to none. */
const reach = 24;
const settle = 'cubic-bezier(0.23, 1, 0.32, 1)';

const taskOf = (active: Active) => active.data.current as TaskListItem;
const columnOf = (over: Over | null) => over?.id as TaskStatus | undefined;

/** The column the pointer is over. A card moved by keyboard stays at its height, so only its side counts. */
const nearestColumn: CollisionDetection = ({
  collisionRect,
  droppableContainers,
  droppableRects,
  pointerCoordinates,
}) => {
  const x = pointerCoordinates?.x ?? collisionRect.left + collisionRect.width / 2;
  return droppableContainers
    .flatMap(({ id }) => {
      const rect = droppableRects.get(id);
      if (rect === undefined) return [];
      const y = pointerCoordinates?.y ?? rect.top;
      const away = Math.max(rect.left - x, x - rect.right, rect.top - y, y - rect.bottom, 0);
      return away > reach ? [] : [{ id, data: { value: away } }];
    })
    .sort((a, b) => a.data.value - b.data.value);
};

/** Where an arrow key takes the card: the middle of the column on that side. */
const toColumnBeside =
  (direction: Direction): KeyboardCoordinateGetter =>
  (event, { context, currentCoordinates }) => {
    if (!event.code.startsWith('Arrow')) return undefined;
    // The page doesn't scroll away under a card that's being carried.
    event.preventDefault();
    const { active, over, collisionRect, droppableRects } = context;
    if (active === null) return undefined;
    const from = columnOf(over) ?? taskOf(active).status;
    const to = columnBeside(from, event.code, direction);
    const rect = droppableRects.get(to);
    if (to === from || rect === undefined) return undefined;
    const width = collisionRect?.width ?? rect.width;
    return { ...currentCoordinates, x: rect.left + (rect.width - width) / 2 };
  };

interface BoardDraggingProps {
  onDrop: (task: TaskListItem, to: TaskStatus) => void;
  /** The card as it's carried: how it looks, with nothing in it to press. */
  carried: (task: TaskListItem) => ReactNode;
  children: ReactNode;
}

export function BoardDragging({ onDrop, carried, children }: BoardDraggingProps) {
  const { t } = useTranslation();
  const { direction } = usePreferences();
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const [task, setTask] = useState<TaskListItem | undefined>();
  /** The column a screen reader last heard of, so it isn't told twice. */
  const heard = useRef<TaskStatus | undefined>(undefined);

  const keyboard = useMemo(
    () => ({
      keyboardCodes: keys,
      coordinateGetter: toColumnBeside(direction),
      scrollBehavior: 'auto' as const,
    }),
    [direction],
  );
  const sensors = useSensors(
    useSensor(MouseSensor, mouse),
    useSensor(TouchSensor, finger),
    useSensor(KeyboardSensor, keyboard),
  );

  const words = (active: Active, status: TaskStatus) => ({
    title: taskOf(active).title,
    status: t(`tasks.statuses.${status}`),
  });
  const stays = (active: Active) => t('tasks.board.stays', words(active, taskOf(active).status));

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={nearestColumn}
      accessibility={{
        screenReaderInstructions: { draggable: t('tasks.board.keys') },
        announcements: {
          onDragStart({ active }) {
            const { status } = taskOf(active);
            heard.current = status;
            return t('tasks.board.picked', words(active, status));
          },
          onDragOver({ active, over }) {
            const status = columnOf(over);
            if (status === undefined || status === heard.current) return undefined;
            heard.current = status;
            return t('tasks.board.over', words(active, status));
          },
          onDragEnd({ active, over }) {
            const status = columnOf(over);
            return status === undefined || status === taskOf(active).status
              ? stays(active)
              : t('tasks.board.moved', words(active, status));
          },
          onDragCancel: ({ active }) => stays(active),
        },
      }}
      onDragStart={({ active }) => setTask(taskOf(active))}
      onDragCancel={() => setTask(undefined)}
      onDragEnd={({ active, over }) => {
        setTask(undefined);
        const to = columnOf(over);
        if (to !== undefined && to !== taskOf(active).status) onDrop(taskOf(active), to);
      }}
    >
      {children}
      {createPortal(
        <DragOverlay
          className="board-carried"
          // By keyboard it glides to the next column. Under a pointer it's always right there.
          transition={(event) =>
            event instanceof KeyboardEvent && !still ? `transform 160ms ${settle}` : undefined
          }
          dropAnimation={still ? null : { duration: 180, easing: settle }}
        >
          {task !== undefined && carried(task)}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

/** A column that cards can be dropped on. */
export function useDropColumn(status: TaskStatus) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return { ref: setNodeRef, over: isOver };
}

/**
 * A card that can be dragged: `card` goes on all of it, for a mouse or a finger, and `handle` on the
 * link in it, for the keyboard.
 */
export function useDragCard(task: TaskListItem) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: task.id,
    data: task,
  });
  const { onKeyDown, ...pointer } = listeners ?? {};
  const instructions = attributes['aria-describedby'];
  return {
    canDrag: onKeyDown !== undefined,
    dragging: isDragging,
    card: { ref: setNodeRef, ...pointer },
    handle: {
      ref: setActivatorNodeRef,
      ...(onKeyDown === undefined ? {} : { onKeyDown: onKeyDown as KeyboardEventHandler }),
      // There are none without BoardDragging around it.
      ...(instructions === '' ? {} : { 'aria-describedby': instructions }),
    },
  };
}

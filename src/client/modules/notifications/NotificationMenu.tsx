// The list under the bell (SPEC-notifications §6, §8), a sheet from the bottom on phones. It's loaded
// after the page (lazy-menu.tsx).
// - It's a menu: the button opens and closes it, arrow keys move between lines, and Escape closes it
//   and returns focus to the bell. Opening a line marks it read and goes to its item.
// - It asks for the newest notifications each time it opens.
import {
  CalendarDays,
  CalendarCheck,
  CalendarX,
  CircleX,
  ClockAlert,
  MessageSquare,
  ReceiptText,
  SquareCheck,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type {
  NotificationIcon,
  NotificationItem,
  NotificationPage,
} from '../../../shared/notifications/types.ts';
import { notificationTypes } from '../../../shared/notifications/types.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import type { LazyMenuProps } from '../../components/ui/lazy-menu.tsx';
import { api } from '../../lib/api.ts';
import { workspaceHref } from '../identity/paths.ts';
import { notificationText, timeAgo } from './format.ts';

const icons: Record<NotificationIcon, LucideIcon> = {
  'user-plus': UserPlus,
  calendar: CalendarDays,
  'calendar-check': CalendarCheck,
  'calendar-x': CalendarX,
  'square-check': SquareCheck,
  'message-square': MessageSquare,
  'clock-alert': ClockAlert,
  receipt: ReceiptText,
  'circle-x': CircleX,
};

type List =
  | { status: 'loading' }
  | { status: 'failed' }
  | {
      status: 'ready';
      items: NotificationItem[];
      next: string | null;
      /** Loading the next page. */
      more: boolean;
      /** When the list was loaded: "5 min ago" counts from here. */
      at: number;
    };

interface NotificationListProps {
  workspace: string;
  /** The notifications' address on the server. */
  base: string;
  unread: number;
  /** The server knows that something was read: count again. */
  onRead: () => void;
  onAllRead: () => void;
}

export default function NotificationMenu({
  trigger,
  defaultOpen,
  ...list
}: NotificationListProps & LazyMenuProps) {
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent className="notifications-panel">
        <NotificationList {...list} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NotificationList({ workspace, base, unread, onRead, onAllRead }: NotificationListProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [list, setList] = useState<List>({ status: 'loading' });
  const latestList = useRef(0);

  const load = useCallback(
    (before?: string) => {
      const run = ++latestList.current;
      if (before === undefined) setList({ status: 'loading' });
      else
        setList((current) => (current.status === 'ready' ? { ...current, more: true } : current));
      const query = before === undefined ? '' : `?before=${encodeURIComponent(before)}`;
      api
        .get<NotificationPage>(`${base}${query}`)
        .then((page) => {
          if (run !== latestList.current) return;
          setList((current) => ({
            status: 'ready',
            items:
              before !== undefined && current.status === 'ready'
                ? [...current.items, ...page.items]
                : page.items,
            next: page.next,
            more: false,
            at: Date.now(),
          }));
        })
        .catch(() => {
          if (run === latestList.current) setList({ status: 'failed' });
        });
    },
    [base],
  );

  const markRead = (ids: (items: NotificationItem[]) => Set<string>) =>
    setList((current) => {
      if (current.status !== 'ready') return current;
      const marked = ids(current.items);
      return {
        ...current,
        items: current.items.map((item) => (marked.has(item.id) ? { ...item, read: true } : item)),
      };
    });

  function open(item: NotificationItem) {
    if (!item.read) {
      markRead(() => new Set([item.id]));
      api
        .post(`${base}/${item.id}/read`)
        .catch(() => undefined) // still unread on the server: it shows again on the next check
        .finally(onRead);
    }
    if (item.subject !== 'gone' && item.subject.path.startsWith('/')) {
      void navigate(workspaceHref(workspace, item.subject.path));
    }
  }

  function markAllRead() {
    markRead((items) => new Set(items.map((item) => item.id)));
    onAllRead();
    api
      .post(`${base}/read-all`)
      .catch(() => undefined)
      .finally(onRead);
  }

  useEffect(load, [load]);

  return (
    <>
      <div className="notifications-head">
        <DropdownMenuLabel className="notifications-title">
          {t('notifications.bell')}
        </DropdownMenuLabel>
        <DropdownMenuItem
          className="notifications-mark-all"
          disabled={
            unread === 0 && !(list.status === 'ready' && list.items.some((item) => !item.read))
          }
          onSelect={(event) => {
            event.preventDefault(); // stays open, showing them read
            markAllRead();
          }}
        >
          {t('notifications.markAllRead')}
        </DropdownMenuItem>
      </div>
      <DropdownMenuSeparator />
      {list.status === 'loading' && (
        <DropdownMenuLabel className="notifications-status">
          {t('platform.app.loading')}
        </DropdownMenuLabel>
      )}
      {list.status === 'failed' && (
        <>
          <DropdownMenuLabel className="notifications-status">
            {t('notifications.failed')}
          </DropdownMenuLabel>
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              load();
            }}
          >
            {t('notifications.retry')}
          </DropdownMenuItem>
        </>
      )}
      {list.status === 'ready' && list.items.length === 0 && (
        <DropdownMenuLabel className="notifications-status">
          {t('notifications.empty')}
        </DropdownMenuLabel>
      )}
      {list.status === 'ready' &&
        list.items.map((item) => {
          const Icon = icons[notificationTypes[item.type].icon];
          return (
            <DropdownMenuItem
              key={item.id}
              className="notification"
              data-read={item.read}
              onSelect={() => open(item)}
            >
              <Icon className="notification-icon" aria-hidden="true" />
              <span className="notification-body">
                <span className="notification-text">
                  {notificationText(item, t, i18n.language)}
                </span>
                <time className="notification-time" dateTime={item.at}>
                  {timeAgo(item.at, list.at, i18n.language)}
                </time>
              </span>
              {!item.read && (
                <span className="notification-dot">
                  <span className="visually-hidden">{t('notifications.unread')}</span>
                </span>
              )}
            </DropdownMenuItem>
          );
        })}
      {list.status === 'ready' && list.next !== null && (
        <DropdownMenuItem
          className="notifications-older"
          disabled={list.more}
          onSelect={(event) => {
            event.preventDefault();
            load(list.next ?? undefined);
          }}
        >
          {t('notifications.older')}
        </DropdownMenuItem>
      )}
    </>
  );
}

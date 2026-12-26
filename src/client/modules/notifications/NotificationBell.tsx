// The bell in the top bar (SPEC-notifications §6, §8): the unread count as a badge, checked every
// minute while the page is visible, and the list under it (a sheet from the bottom on phones).
// - The button's name says it all: "Notifications, 3 unread". The badge itself is hidden from
//   screen readers, and a polite live region says only when the count goes up.
// - The list is a menu: the button opens and closes it, arrow keys move between lines, and Escape
//   closes it and returns focus to the bell. Opening a line marks it read and goes to its item.
// - A 401 from the count stops the checks and lets the session gate take over (signed out).
import {
  Bell,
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
  UnreadCount,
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
import { IconButton } from '../../components/ui/icon-button.tsx';
import { api } from '../../lib/api.ts';
import { workspaceHref } from '../identity/paths.ts';
import { useSession } from '../identity/session.tsx';
import { badgeText, notificationText, timeAgo } from './format.ts';
import { startPolling, type Poller } from './poller.ts';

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

/** How long "New notifications: 2" stays in the live region, so the next one is a change too. */
const announcementMs = 5_000;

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

export function NotificationBell() {
  const { t, i18n } = useTranslation();
  const { session, recheck } = useSession();
  const navigate = useNavigate();
  const workspace = session.workspace.slug;
  const base = `/api/c/${encodeURIComponent(workspace)}/notifications`;

  const [unread, setUnread] = useState(0);
  const [added, setAdded] = useState(0);
  const [list, setList] = useState<List>({ status: 'loading' });
  const poller = useRef<Poller | null>(null);
  const known = useRef<number | undefined>(undefined);
  const latestList = useRef(0);
  // The session's recheck changes with every page change (it uses the router's navigate), and the
  // poller mustn't restart each time, so it calls the latest one through a ref.
  const recheckLatest = useRef(recheck);
  useEffect(() => {
    recheckLatest.current = recheck;
  }, [recheck]);

  useEffect(() => {
    known.current = undefined;
    const started = startPolling({
      fetchUnread: () => api.get<UnreadCount>(`${base}/count`).then((answer) => answer.unread),
      onUnread: (count) => {
        // Said only when it goes up, never on the first check or every minute.
        if (known.current !== undefined && count > known.current) setAdded(count - known.current);
        known.current = count;
        setUnread(count);
      },
      onSignedOut: () => recheckLatest.current(),
    });
    poller.current = started;
    return () => started.stop();
  }, [base]);

  useEffect(() => {
    if (added === 0) return;
    const timer = setTimeout(() => setAdded(0), announcementMs);
    return () => clearTimeout(timer);
  }, [added]);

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
        .finally(() => poller.current?.refresh());
    }
    if (item.subject !== 'gone' && item.subject.path.startsWith('/')) {
      void navigate(workspaceHref(workspace, item.subject.path));
    }
  }

  function markAllRead() {
    markRead((items) => new Set(items.map((item) => item.id)));
    setUnread(0);
    api
      .post(`${base}/read-all`)
      .catch(() => undefined)
      .finally(() => poller.current?.refresh());
  }

  // The name holds what the badge shows, "99+" included (WCAG 2.5.3).
  const badge = badgeText(unread);
  const label =
    badge === null ? t('notifications.bell') : t('notifications.bellUnread', { unread: badge });

  return (
    <>
      <DropdownMenu
        onOpenChange={(opened) => {
          if (opened) load();
        }}
      >
        <DropdownMenuTrigger asChild>
          <IconButton label={label} className="bell">
            <Bell className="size-5" aria-hidden="true" />
            {badge !== null && (
              <span className="bell-badge" aria-hidden="true">
                {badge}
              </span>
            )}
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="notifications-panel">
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
        </DropdownMenuContent>
      </DropdownMenu>
      {/* A polite live region with no role, so it's never mistaken for a page's own status. */}
      <span className="visually-hidden bell-announcement" aria-live="polite" aria-atomic="true">
        {added > 0 ? t('notifications.announce', { added }) : ''}
      </span>
    </>
  );
}

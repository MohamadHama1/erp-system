// The bell in the top bar (SPEC-notifications §6, §8): the unread count as a badge, checked every
// minute while the page is visible. The list under it is loaded after the page (NotificationMenu.tsx).
// - The button's name says it all: "Notifications, 3 unread". The badge itself is hidden from
//   screen readers, and a polite live region says only when the count goes up.
// - A 401 from the count stops the checks and lets the session gate take over (signed out).
import { Bell } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UnreadCount } from '../../../shared/notifications/types.ts';
import { LazyMenu } from '../../components/ui/lazy-menu.tsx';
import { api } from '../../lib/api.ts';
import { useSession } from '../identity/session.tsx';
import { badgeText } from './format.ts';
import { startPolling, type Poller } from './poller.ts';

/** How long "New notifications: 2" stays in the live region, so the next one is a change too. */
const announcementMs = 5_000;

const list = () => import('./NotificationMenu.tsx');

export function NotificationBell() {
  const { t } = useTranslation();
  const { session, recheck } = useSession();
  const workspace = session.workspace.slug;
  const base = `/api/c/${encodeURIComponent(workspace)}/notifications`;

  const [unread, setUnread] = useState(0);
  const [added, setAdded] = useState(0);
  const poller = useRef<Poller | null>(null);
  const known = useRef<number | undefined>(undefined);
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

  const onRead = useCallback(() => poller.current?.refresh(), []);
  const onAllRead = useCallback(() => setUnread(0), []);

  // The name holds what the badge shows, "99+" included (WCAG 2.5.3).
  const badge = badgeText(unread);
  const label =
    badge === null ? t('notifications.bell') : t('notifications.bellUnread', { unread: badge });

  return (
    <>
      <LazyMenu
        load={list}
        menu={{ workspace, base, unread, onRead, onAllRead }}
        label={label}
        className="bell"
      >
        <Bell className="size-5" aria-hidden="true" />
        {badge !== null && (
          <span className="bell-badge" aria-hidden="true">
            {badge}
          </span>
        )}
      </LazyMenu>
      {/* A polite live region with no role, so it's never mistaken for a page's own status. */}
      <span className="visually-hidden bell-announcement" aria-live="polite" aria-atomic="true">
        {added > 0 ? t('notifications.announce', { added }) : ''}
      </span>
    </>
  );
}

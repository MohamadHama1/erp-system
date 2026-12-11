// The app's pages, the module (app.md §4) that owns each one, and the permission that opens it
// (app.md §5's matrix, SPEC-identity "T23: design"). Each module replaces its placeholder route with
// its own lazy-loaded pages when it's built. Hiding a page is only a convenience: the server checks
// every request on its own (ADM-1).
import {
  Calendar,
  ChartColumn,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Receipt,
  Settings,
  SquareCheckBig,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { can, type Permission } from '../../../shared/identity/permissions.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';

export type PageKey =
  | 'dashboard'
  | 'tasks'
  | 'projects'
  | 'customers'
  | 'quotes'
  | 'invoices'
  | 'expenses'
  | 'calendar'
  | 'staff'
  | 'reports'
  | 'settings';

export interface NavItem {
  key: PageKey;
  path: string;
  icon: LucideIcon;
  group: 'main' | 'other';
  module:
    'insights' | 'tasks' | 'customers' | 'sales' | 'finance' | 'calendar' | 'staff' | 'company';
  /** Needed to open the page. The dashboard has none: it follows the role on its own (app.md §5). */
  permission?: Permission;
}

export const navItems: readonly NavItem[] = [
  { key: 'dashboard', path: '/', icon: LayoutDashboard, group: 'main', module: 'insights' },
  {
    key: 'tasks',
    path: '/tasks',
    icon: SquareCheckBig,
    group: 'main',
    module: 'tasks',
    permission: 'tasks:read',
  },
  {
    key: 'projects',
    path: '/projects',
    icon: FolderKanban,
    group: 'main',
    module: 'tasks',
    permission: 'tasks:read',
  },
  {
    key: 'customers',
    path: '/customers',
    icon: Users,
    group: 'main',
    module: 'customers',
    permission: 'customers:read',
  },
  {
    key: 'quotes',
    path: '/quotes',
    icon: FileText,
    group: 'main',
    module: 'sales',
    permission: 'sales:read',
  },
  {
    key: 'invoices',
    path: '/invoices',
    icon: Receipt,
    group: 'main',
    module: 'sales',
    permission: 'sales:read',
  },
  {
    key: 'expenses',
    path: '/expenses',
    icon: Wallet,
    group: 'main',
    module: 'finance',
    permission: 'expenses:read',
  },
  {
    key: 'calendar',
    path: '/calendar',
    icon: Calendar,
    group: 'main',
    module: 'calendar',
    permission: 'calendar:read',
  },
  {
    key: 'staff',
    path: '/staff',
    icon: UserCheck,
    group: 'main',
    module: 'staff',
    permission: 'staff:read',
  },
  {
    key: 'reports',
    path: '/reports',
    icon: ChartColumn,
    group: 'main',
    module: 'insights',
    permission: 'finance:read',
  },
  {
    key: 'settings',
    path: '/settings',
    icon: Settings,
    group: 'other',
    module: 'company',
    permission: 'company:manage',
  },
];

/** Whether `role` may open the page, as the permission matrix says. */
export function canOpen(role: SessionRole, item: NavItem): boolean {
  return item.permission === undefined || can(role, item.permission);
}

/** The page a path belongs to: `/customers/42` belongs to Customers. */
export function navItemFor(pathname: string): NavItem | undefined {
  const first = pathname.split('/')[1] ?? '';
  return navItems.find((item) => item.path === `/${first}`);
}

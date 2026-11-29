// The app's pages and the module (app.md §4) that owns each one. Each module replaces its
// placeholder route with its own lazy-loaded pages when it's built.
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
}

export const navItems: readonly NavItem[] = [
  { key: 'dashboard', path: '/', icon: LayoutDashboard, group: 'main', module: 'insights' },
  { key: 'tasks', path: '/tasks', icon: SquareCheckBig, group: 'main', module: 'tasks' },
  { key: 'projects', path: '/projects', icon: FolderKanban, group: 'main', module: 'tasks' },
  { key: 'customers', path: '/customers', icon: Users, group: 'main', module: 'customers' },
  { key: 'quotes', path: '/quotes', icon: FileText, group: 'main', module: 'sales' },
  { key: 'invoices', path: '/invoices', icon: Receipt, group: 'main', module: 'sales' },
  { key: 'expenses', path: '/expenses', icon: Wallet, group: 'main', module: 'finance' },
  { key: 'calendar', path: '/calendar', icon: Calendar, group: 'main', module: 'calendar' },
  { key: 'staff', path: '/staff', icon: UserCheck, group: 'main', module: 'staff' },
  { key: 'reports', path: '/reports', icon: ChartColumn, group: 'main', module: 'insights' },
  { key: 'settings', path: '/settings', icon: Settings, group: 'other', module: 'company' },
];

/** The page a path belongs to: `/customers/42` belongs to Customers. */
export function navItemFor(pathname: string): NavItem | undefined {
  const first = pathname.split('/')[1] ?? '';
  return navItems.find((item) => item.path === `/${first}`);
}

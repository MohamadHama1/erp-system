// Routes (T10, T19–T24). Outside a workspace: sign-in step 1, the workspace reminder, password
// reset, sign-up and invitation links. Inside one, under /c/<workspace>/: its login page, the 2FA pages (behind the
// session gate but outside the shell), and the app behind the session gate, one route group per
// page, each owned by the module noted in nav.ts; the Owner's members, security log and company
// pages sit under Settings, with deleting a member (privacy, T28) under the members page. The
// customer pages (T32), the staff pages (T34), the project pages (T38), the task pages (T39) and the
// quote pages (T42) are the first of the daily-work modules; the others are placeholders so far.
// Pages are lazy-loaded, so the first load only includes the frame and the dashboard, which most
// visits start with (SPEC-platform §8.1, §8.7, SPEC-identity §7–9).
import {
  Children,
  isValidElement,
  lazy,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import { createRoutesFromElements, matchRoutes, Route, Routes, useParams } from 'react-router';
import { AppShell } from './components/layout/AppShell.tsx';
import { navItems } from './components/layout/nav.ts';
import { PublicLayout } from './modules/identity/PublicLayout.tsx';
import { WorkspaceGate } from './modules/identity/session.tsx';
import { DashboardPage } from './modules/insights/DashboardPage.tsx';

type Load<P> = () => Promise<{ default: ComponentType<P> }>;
/** Starts loading a page's code, by the component that shows it. */
const loads = new Map<unknown, () => Promise<unknown>>();

/** A page whose code is loaded when it's opened, or a little sooner: see `loadPageAt`. */
function page<P extends object>(load: Load<P>): LazyExoticComponent<ComponentType<P>> {
  const component = lazy(load);
  loads.set(component, load);
  return component;
}

const ModuleGate = page(() => import('./pages/ModuleGate.tsx'));
const ModulePage = page(() => import('./pages/ModulePage.tsx'));
const NotFoundPage = page(() => import('./pages/NotFoundPage.tsx'));
const SignupPage = page(() => import('./modules/identity/SignupPage.tsx'));
const SignupVerifyPage = page(() => import('./modules/identity/SignupVerifyPage.tsx'));
const WorkspaceStepPage = page(() => import('./modules/identity/WorkspaceStepPage.tsx'));
const WorkspaceReminderPage = page(() => import('./modules/identity/WorkspaceReminderPage.tsx'));
const SignInPage = page(() => import('./modules/identity/SignInPage.tsx'));
const TwoFactorSetupPage = page(() => import('./modules/identity/TwoFactorSetupPage.tsx'));
const TwoFactorSettingsPage = page(() => import('./modules/identity/TwoFactorSettingsPage.tsx'));
const InvitationPage = page(() => import('./modules/identity/InvitationPage.tsx'));
const MembersPage = page(() => import('./modules/identity/MembersPage.tsx'));
const SecurityLogPage = page(() => import('./modules/identity/SecurityLogPage.tsx'));
const CompanySettingsPage = page(() => import('./modules/company/CompanySettingsPage.tsx'));
const CustomersPage = page(() => import('./modules/customers/CustomersPage.tsx'));
const CustomerPage = page(() => import('./modules/customers/CustomerPage.tsx'));
const CustomerHistoryPage = page(() => import('./modules/insights/CustomerHistoryPage.tsx'));
const CustomerFormPage = page(() => import('./modules/customers/CustomerFormPage.tsx'));
const CustomerErasurePage = page(() => import('./modules/customers/CustomerErasurePage.tsx'));
const StaffPage = page(() => import('./modules/staff/StaffPage.tsx'));
const StaffProfilePage = page(() => import('./modules/staff/StaffProfilePage.tsx'));
const StaffFormPage = page(() => import('./modules/staff/StaffFormPage.tsx'));
const LeavePage = page(() => import('./modules/staff/LeavePage.tsx'));
const LeaveFormPage = page(() => import('./modules/staff/LeaveFormPage.tsx'));
const LeaveDetailPage = page(() => import('./modules/staff/LeaveDetailPage.tsx'));
const ProjectsPage = page(() => import('./modules/tasks/ProjectsPage.tsx'));
const ProjectPage = page(() => import('./modules/tasks/ProjectPage.tsx'));
const ProjectFormPage = page(() => import('./modules/tasks/ProjectFormPage.tsx'));
const TasksPage = page(() => import('./modules/tasks/TasksPage.tsx'));
const TaskPage = page(() => import('./modules/tasks/TaskPage.tsx'));
const TaskFormPage = page(() => import('./modules/tasks/TaskFormPage.tsx'));
const CalendarPage = page(() => import('./modules/calendar/CalendarPage.tsx'));
const AppointmentPage = page(() => import('./modules/calendar/AppointmentPage.tsx'));
const AppointmentFormPage = page(() => import('./modules/calendar/AppointmentFormPage.tsx'));
const ExpensesPage = page(() => import('./modules/finance/ExpensesPage.tsx'));
const OverviewPage = page(() => import('./modules/finance/OverviewPage.tsx'));
const ExpensePage = page(() => import('./modules/finance/ExpensePage.tsx'));
const ExpenseFormPage = page(() => import('./modules/finance/ExpenseFormPage.tsx'));
const QuotesPage = page(() => import('./modules/sales/QuotesPage.tsx'));
const QuotePage = page(() => import('./modules/sales/QuotePage.tsx'));
const QuoteFormPage = page(() => import('./modules/sales/QuoteFormPage.tsx'));
const InvoicesPage = page(() => import('./modules/sales/InvoicesPage.tsx'));
const InvoicePage = page(() => import('./modules/sales/InvoicePage.tsx'));
const InvoiceFormPage = page(() => import('./modules/sales/InvoiceFormPage.tsx'));
const InvoiceReviewPage = page(() => import('./modules/sales/InvoiceReviewPage.tsx'));
const ReportsPage = page(() => import('./modules/insights/ReportsPage.tsx'));
const ErasurePage = page(() => import('./modules/privacy/ErasurePage.tsx'));
const NoticePage = page(() => import('./modules/privacy/NoticePage.tsx'));
const PasswordResetRequestPage = page(
  () => import('./modules/identity/PasswordResetRequestPage.tsx'),
);
const PasswordResetPage = page(() => import('./modules/identity/PasswordResetPage.tsx'));

/** The pages whose module isn't built yet. */
const built: readonly string[] = [
  'calendar',
  'customers',
  'dashboard',
  'expenses',
  'invoices',
  'projects',
  'quotes',
  'reports',
  'staff',
  'tasks',
];
const placeholders = navItems.filter((item) => !built.includes(item.key));

/** A fresh gate for each workspace, so nothing of one workspace's session carries into another. */
function WorkspaceApp() {
  const { workspace } = useParams();
  return (
    <WorkspaceGate key={workspace}>
      <AppShell />
    </WorkspaceGate>
  );
}

/**
 * The account's own pages, 2FA and the staff privacy notice: signed in, in the frame of the sign-in
 * pages rather than the app shell.
 */
function AccountPage({ setup, children }: { setup: boolean; children: ReactNode }) {
  const { workspace } = useParams();
  return (
    <WorkspaceGate key={workspace} twoFactorSetup={setup}>
      <PublicLayout>{children}</PublicLayout>
    </WorkspaceGate>
  );
}

const routes = (
  <>
    {/* `/` is the website, a page of its own that the server sends (SPEC-website §10.1). */}
    <Route element={<PublicLayout />}>
      <Route path="login" element={<WorkspaceStepPage />} />
      <Route path="login/forgot" element={<WorkspaceReminderPage />} />
      <Route path="login/reset" element={<PasswordResetRequestPage />} />
      <Route path="password-reset" element={<PasswordResetPage />} />
      <Route path="c/:workspace/login" element={<SignInPage />} />
      <Route path="signup" element={<SignupPage />} />
      <Route path="signup/verify" element={<SignupVerifyPage />} />
      <Route path="invite" element={<InvitationPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Route>
    <Route
      path="c/:workspace/two-factor/setup"
      element={
        <AccountPage setup>
          <TwoFactorSetupPage />
        </AccountPage>
      }
    />
    <Route
      path="c/:workspace/account/two-factor"
      element={
        <AccountPage setup={false}>
          <TwoFactorSettingsPage />
        </AccountPage>
      }
    />
    <Route
      path="c/:workspace/privacy"
      element={
        <AccountPage setup={false}>
          <NoticePage />
        </AccountPage>
      }
    />
    <Route path="c/:workspace" element={<WorkspaceApp />}>
      <Route index element={<DashboardPage />} />
      <Route path="settings/members" element={<MembersPage />} />
      <Route path="settings/members/:memberId/delete" element={<ErasurePage />} />
      <Route path="settings/security-log" element={<SecurityLogPage />} />
      <Route path="settings/company" element={<CompanySettingsPage />} />
      <Route path="customers" element={<CustomersPage />} />
      <Route path="customers/new" element={<CustomerFormPage key="new" />} />
      <Route path="customers/:id" element={<CustomerPage />}>
        <Route path="history" element={<CustomerHistoryPage />} />
      </Route>
      <Route path="customers/:id/edit" element={<CustomerFormPage />} />
      <Route path="customers/:id/delete" element={<CustomerErasurePage />} />
      <Route path="projects" element={<ProjectsPage />} />
      <Route path="projects/new" element={<ProjectFormPage key="new" />} />
      <Route path="projects/:id" element={<ProjectPage />} />
      <Route path="projects/:id/edit" element={<ProjectFormPage />} />
      <Route path="tasks" element={<TasksPage />} />
      <Route path="tasks/new" element={<TaskFormPage key="new" />} />
      <Route path="tasks/:id" element={<TaskPage />} />
      <Route path="tasks/:id/edit" element={<TaskFormPage />} />
      <Route path="calendar" element={<CalendarPage />} />
      <Route path="calendar/new" element={<AppointmentFormPage key="new" />} />
      <Route path="calendar/:id" element={<AppointmentPage />} />
      <Route path="calendar/:id/edit" element={<AppointmentFormPage />} />
      <Route path="expenses" element={<ExpensesPage />} />
      <Route path="expenses/new" element={<ExpenseFormPage key="new" />} />
      <Route path="expenses/overview" element={<OverviewPage />} />
      <Route path="expenses/:id" element={<ExpensePage />} />
      <Route path="expenses/:id/edit" element={<ExpenseFormPage />} />
      <Route path="quotes" element={<ModuleGate page="quotes" />}>
        <Route index element={<QuotesPage />} />
        <Route path="new" element={<QuoteFormPage key="new" />} />
        <Route path=":id" element={<QuotePage />} />
        <Route path=":id/edit" element={<QuoteFormPage />} />
      </Route>
      <Route path="invoices" element={<ModuleGate page="invoices" />}>
        <Route index element={<InvoicesPage />} />
        <Route path="new" element={<InvoiceFormPage key="new" />} />
        <Route path=":id" element={<InvoicePage />} />
        <Route path=":id/edit" element={<InvoiceFormPage />} />
        <Route path=":id/issue" element={<InvoiceReviewPage />} />
      </Route>
      <Route path="reports" element={<ModuleGate page="reports" />}>
        <Route index element={<ReportsPage />} />
      </Route>
      <Route path="staff" element={<StaffPage />} />
      <Route path="staff/leave" element={<LeavePage />} />
      <Route path="staff/leave/new" element={<LeaveFormPage />} />
      <Route path="staff/leave/:id" element={<LeaveDetailPage />} />
      <Route path="staff/:id" element={<StaffProfilePage />} />
      <Route path="staff/:id/edit" element={<StaffFormPage />} />
      {placeholders.map((item) => (
        <Route
          key={item.key}
          path={`${item.path.slice(1)}/*`}
          element={<ModulePage page={item.key} />}
        />
      ))}
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </>
);

export function App() {
  return <Routes>{routes}</Routes>;
}

/**
 * Starts loading the code of the page at an address, so it's there by the time the app knows who's
 * signed in (SPEC-platform §8.7). A failure doesn't matter yet: the page itself asks again.
 */
export function loadPageAt(pathname: string): void {
  const start = (node: ReactNode) =>
    Children.forEach(node, (child) => {
      if (!isValidElement<{ children?: ReactNode }>(child)) return;
      loads
        .get(child.type)?.()
        .catch(() => undefined);
      start(child.props.children); // the account's own pages are inside their frame
    });
  for (const { route } of matchRoutes(createRoutesFromElements(routes), pathname) ?? []) {
    start(route.element);
  }
}

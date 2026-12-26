// Routes (T10, T19–T24). Outside a workspace: sign-in step 1, the workspace reminder, password
// reset, sign-up and invitation links. Inside one, under /c/<workspace>/: its login page, the 2FA pages (behind the
// session gate but outside the shell), and the app behind the session gate, one route group per
// page, each owned by the module noted in nav.ts; the Owner's members, security log and company
// pages sit under Settings, with deleting a member (privacy, T28) under the members page. The
// customer pages (T32), the staff pages (T34), the project pages (T38), the task pages (T39) and the
// quote pages (T42) are the first of the daily-work modules; the others are placeholders so far.
// Pages are lazy-loaded, so the first load only includes the frame (SPEC-platform §8.1,
// SPEC-identity §7–9).
import { lazy, type ReactNode } from 'react';
import { Route, Routes, useParams } from 'react-router';
import { AppShell } from './components/layout/AppShell.tsx';
import { navItems } from './components/layout/nav.ts';
import { PublicLayout } from './modules/identity/PublicLayout.tsx';
import { WorkspaceGate } from './modules/identity/session.tsx';

const ModuleGate = lazy(() => import('./pages/ModuleGate.tsx'));
const ModulePage = lazy(() => import('./pages/ModulePage.tsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.tsx'));
const SignupPage = lazy(() => import('./modules/identity/SignupPage.tsx'));
const SignupVerifyPage = lazy(() => import('./modules/identity/SignupVerifyPage.tsx'));
const WorkspaceStepPage = lazy(() => import('./modules/identity/WorkspaceStepPage.tsx'));
const WorkspaceReminderPage = lazy(() => import('./modules/identity/WorkspaceReminderPage.tsx'));
const SignInPage = lazy(() => import('./modules/identity/SignInPage.tsx'));
const TwoFactorSetupPage = lazy(() => import('./modules/identity/TwoFactorSetupPage.tsx'));
const TwoFactorSettingsPage = lazy(() => import('./modules/identity/TwoFactorSettingsPage.tsx'));
const InvitationPage = lazy(() => import('./modules/identity/InvitationPage.tsx'));
const MembersPage = lazy(() => import('./modules/identity/MembersPage.tsx'));
const SecurityLogPage = lazy(() => import('./modules/identity/SecurityLogPage.tsx'));
const CompanySettingsPage = lazy(() => import('./modules/company/CompanySettingsPage.tsx'));
const CustomersPage = lazy(() => import('./modules/customers/CustomersPage.tsx'));
const CustomerPage = lazy(() => import('./modules/customers/CustomerPage.tsx'));
const CustomerFormPage = lazy(() => import('./modules/customers/CustomerFormPage.tsx'));
const CustomerErasurePage = lazy(() => import('./modules/customers/CustomerErasurePage.tsx'));
const StaffPage = lazy(() => import('./modules/staff/StaffPage.tsx'));
const StaffProfilePage = lazy(() => import('./modules/staff/StaffProfilePage.tsx'));
const StaffFormPage = lazy(() => import('./modules/staff/StaffFormPage.tsx'));
const LeavePage = lazy(() => import('./modules/staff/LeavePage.tsx'));
const LeaveFormPage = lazy(() => import('./modules/staff/LeaveFormPage.tsx'));
const LeaveDetailPage = lazy(() => import('./modules/staff/LeaveDetailPage.tsx'));
const ProjectsPage = lazy(() => import('./modules/tasks/ProjectsPage.tsx'));
const ProjectPage = lazy(() => import('./modules/tasks/ProjectPage.tsx'));
const ProjectFormPage = lazy(() => import('./modules/tasks/ProjectFormPage.tsx'));
const TasksPage = lazy(() => import('./modules/tasks/TasksPage.tsx'));
const TaskPage = lazy(() => import('./modules/tasks/TaskPage.tsx'));
const TaskFormPage = lazy(() => import('./modules/tasks/TaskFormPage.tsx'));
const CalendarPage = lazy(() => import('./modules/calendar/CalendarPage.tsx'));
const AppointmentPage = lazy(() => import('./modules/calendar/AppointmentPage.tsx'));
const AppointmentFormPage = lazy(() => import('./modules/calendar/AppointmentFormPage.tsx'));
const ExpensesPage = lazy(() => import('./modules/finance/ExpensesPage.tsx'));
const OverviewPage = lazy(() => import('./modules/finance/OverviewPage.tsx'));
const ExpensePage = lazy(() => import('./modules/finance/ExpensePage.tsx'));
const ExpenseFormPage = lazy(() => import('./modules/finance/ExpenseFormPage.tsx'));
const QuotesPage = lazy(() => import('./modules/sales/QuotesPage.tsx'));
const QuotePage = lazy(() => import('./modules/sales/QuotePage.tsx'));
const QuoteFormPage = lazy(() => import('./modules/sales/QuoteFormPage.tsx'));
const InvoicesPage = lazy(() => import('./modules/sales/InvoicesPage.tsx'));
const InvoicePage = lazy(() => import('./modules/sales/InvoicePage.tsx'));
const InvoiceFormPage = lazy(() => import('./modules/sales/InvoiceFormPage.tsx'));
const InvoiceReviewPage = lazy(() => import('./modules/sales/InvoiceReviewPage.tsx'));
const ErasurePage = lazy(() => import('./modules/privacy/ErasurePage.tsx'));
const NoticePage = lazy(() => import('./modules/privacy/NoticePage.tsx'));
const PasswordResetRequestPage = lazy(
  () => import('./modules/identity/PasswordResetRequestPage.tsx'),
);
const PasswordResetPage = lazy(() => import('./modules/identity/PasswordResetPage.tsx'));

/** The pages whose module isn't built yet. */
const built: readonly string[] = [
  'calendar',
  'customers',
  'expenses',
  'invoices',
  'projects',
  'quotes',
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

export function App() {
  return (
    <Routes>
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
        <Route path="settings/members" element={<MembersPage />} />
        <Route path="settings/members/:memberId/delete" element={<ErasurePage />} />
        <Route path="settings/security-log" element={<SecurityLogPage />} />
        <Route path="settings/company" element={<CompanySettingsPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="customers/new" element={<CustomerFormPage key="new" />} />
        <Route path="customers/:id" element={<CustomerPage />} />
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
        <Route path="staff" element={<StaffPage />} />
        <Route path="staff/leave" element={<LeavePage />} />
        <Route path="staff/leave/new" element={<LeaveFormPage />} />
        <Route path="staff/leave/:id" element={<LeaveDetailPage />} />
        <Route path="staff/:id" element={<StaffProfilePage />} />
        <Route path="staff/:id/edit" element={<StaffFormPage />} />
        {placeholders.map((item) =>
          item.path === '/' ? (
            <Route key={item.key} index element={<ModulePage page={item.key} />} />
          ) : (
            <Route
              key={item.key}
              path={`${item.path.slice(1)}/*`}
              element={<ModulePage page={item.key} />}
            />
          ),
        )}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

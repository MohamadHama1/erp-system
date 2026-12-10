// Routes (T10, T19). Outside a workspace: sign-in step 1, the workspace reminder and sign-up. Inside
// one, under /c/<workspace>/: its login page, and the app behind the session gate, one route group
// per page, each owned by the module noted in nav.ts. Pages are lazy-loaded, so the first load only
// includes the frame (SPEC-platform §8.1, SPEC-identity §7).
import { lazy } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router';
import { AppShell } from './components/layout/AppShell.tsx';
import { navItems } from './components/layout/nav.ts';
import { PublicLayout } from './modules/identity/PublicLayout.tsx';
import { WorkspaceGate } from './modules/identity/session.tsx';

const ModulePage = lazy(() => import('./pages/ModulePage.tsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.tsx'));
const SignupPage = lazy(() => import('./modules/identity/SignupPage.tsx'));
const SignupVerifyPage = lazy(() => import('./modules/identity/SignupVerifyPage.tsx'));
const WorkspaceStepPage = lazy(() => import('./modules/identity/WorkspaceStepPage.tsx'));
const WorkspaceReminderPage = lazy(() => import('./modules/identity/WorkspaceReminderPage.tsx'));
const SignInPage = lazy(() => import('./modules/identity/SignInPage.tsx'));

/** A fresh gate for each workspace, so nothing of one workspace's session carries into another. */
function WorkspaceApp() {
  const { workspace } = useParams();
  return (
    <WorkspaceGate key={workspace}>
      <AppShell />
    </WorkspaceGate>
  );
}

export function App() {
  return (
    <Routes>
      {/* `/` becomes the website (T24a); until then it opens sign-in. */}
      <Route index element={<Navigate to="/login" replace />} />
      <Route element={<PublicLayout />}>
        <Route path="login" element={<WorkspaceStepPage />} />
        <Route path="login/forgot" element={<WorkspaceReminderPage />} />
        <Route path="c/:workspace/login" element={<SignInPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route path="signup/verify" element={<SignupVerifyPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="c/:workspace" element={<WorkspaceApp />}>
        {navItems.map((item) =>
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

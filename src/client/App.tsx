// Routes (T10). One route group per page, each owned by the module noted in nav.ts. Pages are
// lazy-loaded, so the first load only includes the shell (SPEC-platform §8.1).
import { lazy } from 'react';
import { Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell.tsx';
import { navItems } from './components/layout/nav.ts';
import { PublicLayout } from './modules/identity/PublicLayout.tsx';

const ModulePage = lazy(() => import('./pages/ModulePage.tsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.tsx'));
const SignupPage = lazy(() => import('./modules/identity/SignupPage.tsx'));
const SignupVerifyPage = lazy(() => import('./modules/identity/SignupVerifyPage.tsx'));

export function App() {
  return (
    <Routes>
      {/* Outside any workspace: sign-up now, sign-in and the website later (SPEC-identity §7). */}
      <Route element={<PublicLayout />}>
        <Route path="signup" element={<SignupPage />} />
        <Route path="signup/verify" element={<SignupVerifyPage />} />
      </Route>
      <Route element={<AppShell />}>
        {navItems.map((item) =>
          item.path === '/' ? (
            <Route key={item.key} index element={<ModulePage page={item.key} />} />
          ) : (
            <Route
              key={item.key}
              path={`${item.path}/*`}
              element={<ModulePage page={item.key} />}
            />
          ),
        )}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

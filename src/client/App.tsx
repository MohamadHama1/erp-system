// Routes (T10). One route group per page, each owned by the module noted in nav.ts. Pages are
// lazy-loaded, so the first load only includes the shell (SPEC-platform §8.1).
import { lazy } from 'react';
import { Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell.tsx';
import { navItems } from './components/layout/nav.ts';

const ModulePage = lazy(() => import('./pages/ModulePage.tsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.tsx'));

export function App() {
  return (
    <Routes>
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

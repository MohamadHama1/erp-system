// The pages of a built module that isn't for every role (the permission matrix), such as the quotes
// (T42): whoever may not open them is told so, on any of its addresses. The server refuses that
// module's requests on its own (ADM-1); this only saves a confusing page with nothing on it.
import { Outlet } from 'react-router';
import { canOpen, navItems, type PageKey } from '../components/layout/nav.ts';
import { useSession } from '../modules/identity/session.tsx';
import ModulePage from './ModulePage.tsx';

export default function ModuleGate({ page }: { page: PageKey }) {
  const { session } = useSession();
  const item = navItems.find((candidate) => candidate.key === page);
  return item !== undefined && canOpen(session.role, item) ? (
    <Outlet />
  ) : (
    <ModulePage page={page} />
  );
}

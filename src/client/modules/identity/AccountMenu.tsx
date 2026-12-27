// The account menu in the top bar (SPEC-identity §7–9). What it holds is loaded after the page
// (lazy-menu.tsx).
import { CircleUser } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LazyMenu } from '../../components/ui/lazy-menu.tsx';

const actions = () => import('./AccountActions.tsx');

export function AccountMenu() {
  const { t } = useTranslation();
  return (
    <LazyMenu load={actions} menu={{}} label={t('platform.header.account')}>
      <CircleUser className="size-5" aria-hidden="true" />
    </LazyMenu>
  );
}

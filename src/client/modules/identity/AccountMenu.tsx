// The account menu in the top bar (SPEC-identity §7, T19): who is signed in, to which workspace and
// with which role, and Sign out.
import { CircleUser, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { useSession } from './session.tsx';

export function AccountMenu() {
  const { t } = useTranslation();
  const { session, signOut } = useSession();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={t('platform.header.account')}>
          <CircleUser className="size-5" aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="account-menu">
        <DropdownMenuLabel className="account-summary">
          <span className="account-name">{session.user.name}</span>
          <span className="account-email">
            <bdi dir="ltr">{session.user.email}</bdi>
          </span>
          <span className="account-workspace">
            {t('identity.account.roleIn', {
              role: t(`identity.account.roles.${session.role}`),
              company: session.workspace.name,
            })}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut className="menu-item-icon menu-item-icon-directional" aria-hidden="true" />
          {t('identity.account.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

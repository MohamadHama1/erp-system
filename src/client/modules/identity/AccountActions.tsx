// What the account menu holds (SPEC-identity §7–9, T19–T24): who is signed in, to which
// workspace and with which role, "Company details", "Members" and "Security log" for whoever the
// permission matrix lets manage them (the Owner), "Two-step sign-in", the company's privacy notice
// for everyone (SPEC-privacy §8.2, T29), and Sign out. Loaded after the page (lazy-menu.tsx).
import { Building2, FileLock2, LogOut, ScrollText, ShieldCheck, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import type { LazyMenuProps } from '../../components/ui/lazy-menu.tsx';
import { privacyNoticeHref } from '../privacy/paths.ts';
import {
  companySettingsHref,
  membersHref,
  securityLogHref,
  twoFactorSettingsHref,
} from './paths.ts';
import { useSession } from './session.tsx';

export default function AccountActions({ trigger, defaultOpen }: LazyMenuProps) {
  const { t } = useTranslation();
  const { session, signOut } = useSession();
  const navigate = useNavigate();

  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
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
        {can(session.role, 'company:manage') && (
          <DropdownMenuItem
            onSelect={() => void navigate(companySettingsHref(session.workspace.slug))}
          >
            <Building2 className="menu-item-icon" aria-hidden="true" />
            {t('identity.account.company')}
          </DropdownMenuItem>
        )}
        {can(session.role, 'members:manage') && (
          <DropdownMenuItem onSelect={() => void navigate(membersHref(session.workspace.slug))}>
            <Users className="menu-item-icon" aria-hidden="true" />
            {t('identity.account.members')}
          </DropdownMenuItem>
        )}
        {can(session.role, 'security-log:read') && (
          <DropdownMenuItem onSelect={() => void navigate(securityLogHref(session.workspace.slug))}>
            <ScrollText className="menu-item-icon" aria-hidden="true" />
            {t('identity.account.securityLog')}
          </DropdownMenuItem>
        )}
        {/* A demo company's Owner has none (SPEC-website §9.3). */}
        {session.demoEndsAt === undefined && (
          <DropdownMenuItem
            onSelect={() => void navigate(twoFactorSettingsHref(session.workspace.slug))}
          >
            <ShieldCheck className="menu-item-icon" aria-hidden="true" />
            {t('identity.account.twoFactor')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void navigate(privacyNoticeHref(session.workspace.slug))}>
          <FileLock2 className="menu-item-icon" aria-hidden="true" />
          {t('identity.account.privacyNotice')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut className="menu-item-icon menu-item-icon-directional" aria-hidden="true" />
          {t('identity.account.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

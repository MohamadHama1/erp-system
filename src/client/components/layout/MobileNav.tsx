// The navigation drawer for screens under 1024 px. A native <dialog>: it traps focus, closes on
// Escape and returns focus to the menu button by itself, and it needs no injected <style> tag
// (CSP, T10 threat model). Clicking the dimmed backdrop closes it too.
import { X } from 'lucide-react';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../ui/icon-button.tsx';
import { Sidebar } from './Sidebar.tsx';

export function MobileNav({ ref, onClose }: { ref: Ref<HTMLDialogElement>; onClose: () => void }) {
  const { t } = useTranslation();

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label={t('platform.nav.label')}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <IconButton
          label={t('platform.nav.closeMenu')}
          className="drawer-close"
          onClick={onClose}
          autoFocus
        >
          <X className="size-5" aria-hidden="true" />
        </IconButton>
        <Sidebar variant="drawer" onNavigate={onClose} />
      </div>
    </dialog>
  );
}

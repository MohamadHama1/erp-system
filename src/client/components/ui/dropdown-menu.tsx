// Dropdown menu built on Radix (shadcn/ui style). Always non-modal: Radix's modal mode injects a
// <style> tag to lock scrolling, which the CSP blocks (SPEC-platform §8.6, T10 threat model).
// Styles live in styles/components.css.
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { cn } from '../../lib/cn.ts';

export function DropdownMenu(props: Omit<ComponentProps<typeof Menu.Root>, 'modal' | 'dir'>) {
  const { direction } = usePreferences();
  return <Menu.Root {...props} modal={false} dir={direction} />;
}

export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuRadioGroup = Menu.RadioGroup;

export function DropdownMenuContent({
  className,
  sideOffset = 8,
  align = 'end',
  ...props
}: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={sideOffset}
        align={align}
        className={cn('menu-content', className)}
        {...props}
      />
    </Menu.Portal>
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return <Menu.Label className={cn('menu-label', className)} {...props} />;
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn('menu-separator', className)} {...props} />;
}

/** An action, such as Sign out. */
export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Menu.Item>) {
  return <Menu.Item className={cn('menu-item', className)} {...props} />;
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem className={cn('menu-item', className)} {...props}>
      <span className="menu-item-check" aria-hidden="true">
        <Menu.ItemIndicator>
          <Check className="size-4" />
        </Menu.ItemIndicator>
      </span>
      {children}
    </Menu.RadioItem>
  );
}

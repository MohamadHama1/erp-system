// A square button holding one icon. The label is required: it's the button's accessible name and
// its tooltip, since the icon alone says nothing to a screen reader.
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export function IconButton({
  label,
  className,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'aria-label'> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn('icon-button', className)}
      {...props}
    >
      {children}
    </button>
  );
}

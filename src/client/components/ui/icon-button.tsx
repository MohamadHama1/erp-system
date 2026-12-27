// A square button holding one icon. The label is required: it's the button's accessible name and
// its tooltip, since the icon alone says nothing to a screen reader.
import { clsx } from 'clsx';
import type { ComponentProps, ReactNode } from 'react';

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
      className={clsx('icon-button', className)}
      {...props}
    >
      {children}
    </button>
  );
}

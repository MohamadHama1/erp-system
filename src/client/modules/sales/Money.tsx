// An amount on a page (SPEC-sales §16): left to right in every language, in figures that line up.
import type { ReactNode } from 'react';

export function Money({ children }: { children: ReactNode }) {
  return (
    <bdi dir="ltr" className="amount">
      {children}
    </bdi>
  );
}

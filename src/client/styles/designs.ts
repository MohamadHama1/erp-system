// The five switchable designs, approved by the owner on 29 November 2026 (T09).
// Each one is a token set in tokens.css, chosen with `data-design` on <html>; dark mode adds the
// `dark` class. With no `data-design` attribute, the default design applies.
export const designs = ['soft', 'classic', 'violet', 'workspace', 'sky'] as const;

export type Design = (typeof designs)[number];

export const defaultDesign: Design = 'soft';

export function isDesign(value: unknown): value is Design {
  return typeof value === 'string' && (designs as readonly string[]).includes(value);
}

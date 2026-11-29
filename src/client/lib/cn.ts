// Joins class names and resolves Tailwind conflicts (`p-2` then `p-4` keeps `p-4`). tailwind-merge is
// told about the design-token utilities from app.css, so `text-h1` counts as a font size and never
// knocks out a text colour such as `text-muted-foreground`.
import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['body', 'h1', 'h2', 'figure', 'figure-label'],
      radius: ['card', 'control', 'nav', 'mark', 'pill'],
      shadow: ['card'],
      spacing: ['card', 'gap'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}

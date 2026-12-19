// The website's element builder (SPEC-website §10.3). No HTML strings anywhere: every element is
// built with DOM calls, and text always goes in as text (INP-2). Custom properties are set through
// the CSSOM, never a style attribute, so the CSP stays strict (HDR-2).

export type Child = Node | string | number | null | undefined | false | readonly Child[];

export interface Props {
  readonly className?: string;
  readonly dir?: 'ltr' | 'rtl';
  readonly lang?: string;
  /** CSS custom properties, such as `{ '--col': '2' }`. */
  readonly vars?: Readonly<Record<`--${string}`, string>>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.className) el.className = props.className;
  if (props.dir) el.dir = props.dir;
  if (props.lang) el.lang = props.lang;
  for (const [name, value] of Object.entries(props.vars ?? {})) el.style.setProperty(name, value);
  append(el, children);
  return el;
}

function append(el: HTMLElement, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child as readonly Child[]);
    else el.append(typeof child === 'number' ? String(child) : (child as Node | string));
  }
}

/** Wraps a value in Unicode isolates, so a Latin number or name keeps its order in Arabic text. */
export function isolate(value: string | number): string {
  return `⁨${value}⁩`;
}

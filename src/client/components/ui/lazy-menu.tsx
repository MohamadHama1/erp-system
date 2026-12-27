// A button that opens a menu whose code comes later (SPEC-platform §8.7). The menus in the top bar
// take a fifth of the app's code, and nobody opens one before the page is there. So the first load
// only has their buttons, and the rest follows a second later, or as soon as someone reaches for one.
// - Until then it looks and is named the same. Asked for too early, the menu opens when it arrives.
// - Then the menu's own button takes its place, and the focus moves along.
// - The code arrives a moment before that button is drawn, and this one can still be pressed then. So
//   what someone did and the code that arrived are one state, and neither can miss the other.
import {
  useCallback,
  useEffect,
  useState,
  type ComponentType,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { IconButton } from './icon-button.tsx';

/** What a menu gets from the button that loaded it. */
export interface LazyMenuProps {
  /** Its button, for DropdownMenuTrigger. */
  trigger: ReactElement;
  /** Someone asked for it before it was here. */
  defaultOpen: boolean;
}

type Menu<P> = ComponentType<P & LazyMenuProps>;

/** After the page's own content, which matters more. */
const loadAfterMs = 1_000;

/** The menus that are here already, so that another page's button doesn't start over. */
const here = new Map<unknown, unknown>();

export function LazyMenu<P extends object>({
  load,
  menu,
  label,
  className,
  children,
}: {
  /** Imports the module whose default export is the menu. The same function every time. */
  load: () => Promise<{ default: Menu<P> }>;
  /** What the menu needs to know, besides its button. */
  menu: P;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const [loaded, setLoaded] = useState(() => ({
    Menu: here.get(load) as Menu<P> | undefined,
    focused: false,
    open: false,
  }));
  const { Menu, focused, open } = loaded;

  const start = useCallback(() => {
    load().then(
      (module) => {
        here.set(load, module.default);
        setLoaded((now) => (now.Menu === undefined ? { ...now, Menu: module.default } : now));
      },
      () => undefined, // offline: the next try loads it again
    );
  }, [load]);

  useEffect(() => {
    if (Menu !== undefined) return;
    const timer = setTimeout(start, loadAfterMs);
    return () => clearTimeout(timer);
  }, [Menu, start]);

  if (Menu !== undefined) {
    const trigger = (
      <IconButton label={label} className={className} autoFocus={focused && !open}>
        {children}
      </IconButton>
    );
    return <Menu {...menu} trigger={trigger} defaultOpen={open} />;
  }

  const ask = () => {
    setLoaded((now) => ({ ...now, open: true }));
    start();
  };
  // Also when the window loses the focus: the button still has it then.
  const moved = ({ currentTarget }: FocusEvent) => {
    const has = document.activeElement === currentTarget;
    setLoaded((now) => ({ ...now, focused: has }));
  };
  return (
    <IconButton
      label={label}
      className={className}
      aria-haspopup="menu"
      aria-expanded={false}
      onPointerEnter={start}
      onFocus={(event) => {
        moved(event);
        start();
      }}
      onBlur={moved}
      // As the menu's own button does: when it's pressed, not when it's let go.
      onPointerDown={(event) => {
        if (event.button === 0) ask();
      }}
      onClick={ask}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'ArrowDown') ask();
      }}
    >
      {children}
    </IconButton>
  );
}

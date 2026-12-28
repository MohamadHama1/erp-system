import { describe, expect, it, vi } from 'vitest';
import type { PageVisibility } from '../notifications/poller.ts';
import { reloadWhenStale, staleAfterMs } from './reload.ts';

/** A page that's shown and hidden by hand, with a clock of its own. */
function setUp() {
  const listeners = new Set<() => void>();
  let state: DocumentVisibilityState = 'visible';
  let clock = 1_000_000;
  const page: PageVisibility = {
    get visibilityState() {
      return state;
    },
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  const turn = (next: DocumentVisibilityState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const reload = vi.fn();
  const stop = reloadWhenStale(reload, { page, now: () => clock });
  const away = (ms: number) => {
    turn('hidden');
    clock += ms;
    turn('visible');
  };
  return { reload, stop, away, turn, listeners };
}

describe('coming back to the dashboard (SPEC-insights §4)', () => {
  it('loads it again after five minutes, and not a moment before', () => {
    const { reload, away } = setUp();
    away(staleAfterMs - 1);
    expect(reload).not.toHaveBeenCalled();
    away(1); // five minutes since it was loaded, however often someone looked in between
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('counts from the last time it was loaded', () => {
    const { reload, away } = setUp();
    away(staleAfterMs);
    away(staleAfterMs - 1);
    expect(reload).toHaveBeenCalledTimes(1);
    away(staleAfterMs);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('asks for nothing while the page is hidden, or once it’s left', () => {
    const { reload, stop, away, turn, listeners } = setUp();
    turn('hidden');
    turn('hidden');
    expect(reload).not.toHaveBeenCalled();
    stop();
    away(staleAfterMs);
    expect(reload).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});

// The poll's visibility rules (SPEC-notifications §6, §10), with fake timers and a fake page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api.ts';
import { pollIntervalMs, startPolling, type PageVisibility } from './poller.ts';

function fakePage(initial: DocumentVisibilityState = 'visible') {
  const listeners = new Set<() => void>();
  const page = {
    visibilityState: initial,
    addEventListener: (_type: 'visibilitychange', listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: 'visibilitychange', listener: () => void) =>
      listeners.delete(listener),
  } satisfies PageVisibility;
  return {
    page,
    listeners,
    set(state: DocumentVisibilityState) {
      page.visibilityState = state;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** Lets resolved promises run their `.then`s. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startPolling', () => {
  it('checks at once, then every 60 seconds while the page is visible', async () => {
    const fetchUnread = vi.fn(() => Promise.resolve(2));
    const onUnread = vi.fn();
    startPolling({ fetchUnread, onUnread, onSignedOut: vi.fn(), page: fakePage().page });
    await settle();
    expect(fetchUnread).toHaveBeenCalledTimes(1);
    expect(onUnread).toHaveBeenLastCalledWith(2);

    await vi.advanceTimersByTimeAsync(pollIntervalMs - 1);
    expect(fetchUnread).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchUnread).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5 * pollIntervalMs);
    expect(fetchUnread).toHaveBeenCalledTimes(7);
  });

  it('makes no requests while the page is hidden, and checks at once when it’s visible again', async () => {
    const fetchUnread = vi.fn(() => Promise.resolve(0));
    const view = fakePage('hidden');
    startPolling({ fetchUnread, onUnread: vi.fn(), onSignedOut: vi.fn(), page: view.page });
    await vi.advanceTimersByTimeAsync(10 * pollIntervalMs);
    expect(fetchUnread).not.toHaveBeenCalled();

    view.set('visible');
    await settle();
    expect(fetchUnread).toHaveBeenCalledTimes(1);

    // Hidden halfway through the minute: nothing more, however long it stays hidden.
    await vi.advanceTimersByTimeAsync(pollIntervalMs / 2);
    view.set('hidden');
    await vi.advanceTimersByTimeAsync(10 * pollIntervalMs);
    expect(fetchUnread).toHaveBeenCalledTimes(1);

    view.set('visible');
    await settle();
    expect(fetchUnread).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(pollIntervalMs);
    expect(fetchUnread).toHaveBeenCalledTimes(3);
  });

  it('checks at once on refresh, and starts the minute again', async () => {
    const fetchUnread = vi.fn(() => Promise.resolve(1));
    const poller = startPolling({
      fetchUnread,
      onUnread: vi.fn(),
      onSignedOut: vi.fn(),
      page: fakePage().page,
    });
    await vi.advanceTimersByTimeAsync(pollIntervalMs - 10_000);
    poller.refresh();
    await settle();
    expect(fetchUnread).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(pollIntervalMs - 1);
    expect(fetchUnread).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchUnread).toHaveBeenCalledTimes(3);
  });

  it('drops a slow answer that a newer one overtook', async () => {
    const answers: ((n: number) => void)[] = [];
    const fetchUnread = vi.fn(() => new Promise<number>((resolve) => answers.push(resolve)));
    const onUnread = vi.fn();
    const poller = startPolling({
      fetchUnread,
      onUnread,
      onSignedOut: vi.fn(),
      page: fakePage().page,
    });
    poller.refresh(); // marked something read while the first check was on its way
    answers[1]?.(0);
    await settle();
    answers[0]?.(3);
    await settle();
    expect(onUnread.mock.calls).toEqual([[0]]);
  });

  it('stops for good on 401, and hands over to the signed-out handling', async () => {
    const fetchUnread = vi.fn(() => Promise.reject(new ApiError(401, 'UNAUTHENTICATED')));
    const onSignedOut = vi.fn();
    const view = fakePage();
    const poller = startPolling({ fetchUnread, onUnread: vi.fn(), onSignedOut, page: view.page });
    await settle();
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(view.listeners.size).toBe(0);

    await vi.advanceTimersByTimeAsync(10 * pollIntervalMs);
    view.set('hidden');
    view.set('visible');
    poller.refresh();
    await settle();
    expect(fetchUnread).toHaveBeenCalledTimes(1);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('keeps checking after other failures', async () => {
    const fetchUnread = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new ApiError(503, 'UNKNOWN'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(4);
    const onUnread = vi.fn();
    const onSignedOut = vi.fn();
    startPolling({ fetchUnread, onUnread, onSignedOut, page: fakePage().page });
    await vi.advanceTimersByTimeAsync(2 * pollIntervalMs);
    expect(fetchUnread).toHaveBeenCalledTimes(3);
    expect(onUnread).toHaveBeenLastCalledWith(4);
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('stops when asked: no more requests, and no listener left behind', async () => {
    const fetchUnread = vi.fn(() => Promise.resolve(0));
    const view = fakePage();
    const poller = startPolling({
      fetchUnread,
      onUnread: vi.fn(),
      onSignedOut: vi.fn(),
      page: view.page,
    });
    await settle();
    poller.stop();
    await vi.advanceTimersByTimeAsync(10 * pollIntervalMs);
    expect(fetchUnread).toHaveBeenCalledTimes(1);
    expect(view.listeners.size).toBe(0);
  });
});

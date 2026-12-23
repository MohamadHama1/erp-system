// What a page shows of the notes on a customer or the comments on a task: the newest first, and
// where the older ones start.
import type { Remark } from '../../shared/remarks.ts';

export interface RemarkList {
  readonly items: readonly Remark[];
  /** What to ask the older ones with, or null when these are all. */
  readonly next: string | null;
}

/** In the server's order: by the time, and by the ID within the same moment. */
const isOlder = (one: Remark, than: Remark): boolean =>
  one.createdAt < than.createdAt || (one.createdAt === than.createdAt && one.id < than.id);

/** The version that was changed last. */
const latest = (shown: Remark | undefined, loaded: Remark): Remark =>
  shown !== undefined && (shown.editedAt ?? '') > (loaded.editedAt ?? '') ? shown : loaded;

/**
 * The newest page, put into what's shown. `known` are the IDs that were shown when it was asked
 * for, which tells apart what happened meanwhile: one that's shown but wasn't known was just added
 * here, and one that was known but isn't shown was just deleted here.
 */
export function withNewest(
  shown: RemarkList | undefined,
  page: RemarkList,
  known: ReadonlySet<string>,
): RemarkList {
  if (shown === undefined) return page;
  const here = new Map(shown.items.map((one) => [one.id, one]));
  const loaded = new Set(page.items.map(({ id }) => id));
  const last = page.items.at(-1);
  const beyond = (one: Remark) => last !== undefined && isOlder(one, last);

  const added = shown.items.filter(({ id }) => !loaded.has(id) && !known.has(id));
  const newest = page.items.filter(({ id }) => here.has(id) || !known.has(id));
  // The older ones follow on only if the page reaches what was shown. If it doesn't, there may be
  // some in between, and they're a click away.
  const reaches = page.next !== null && page.items.some(({ id }) => known.has(id));
  const older = reaches ? shown.items.filter(beyond) : [];
  return {
    items: [
      ...added.filter((one) => !beyond(one)),
      ...newest.map((one) => latest(here.get(one.id), one)),
      ...older,
    ],
    next: older.length > 0 ? shown.next : page.next,
  };
}

/** An older page after what's shown, unless that has started over meanwhile. */
export function withOlder(
  shown: RemarkList | undefined,
  page: RemarkList,
  askedWith: string,
): RemarkList | undefined {
  if (shown?.next !== askedWith) return shown;
  return { items: [...shown.items, ...page.items], next: page.next };
}

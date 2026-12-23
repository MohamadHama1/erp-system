// Turning the pages of a list whose page is in the address (projects T38, tasks T39).

/**
 * The last page there is, when the reader is past it: it has gone, or never was. Only once the list
 * is the one for their page: until then its total belongs to what they came from.
 */
export function pageInstead(
  list: { page: number; total: number },
  page: number,
  pageSize: number,
): number | undefined {
  const last = Math.max(1, Math.ceil(list.total / pageSize));
  return list.page === page && page > last ? last : undefined;
}

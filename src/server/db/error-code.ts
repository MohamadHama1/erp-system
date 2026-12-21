/**
 * The code of an error or of what caused it, such as ER_LOCK_DEADLOCK or ENOENT: Drizzle wraps the
 * database's error in its own. Never the message, which can hold the query and its values.
 */
export function errorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

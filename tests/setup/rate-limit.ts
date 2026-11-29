// Test helper: an in-memory rate-limit store, for tests that build the app in production mode
// without a database. Never used outside tests: production uses databaseStore() (RATE-1).
import type { FastifyRateLimitStore, FastifyRateLimitStoreCtor } from '@fastify/rate-limit';

export function memoryStore(): FastifyRateLimitStoreCtor {
  const windows = new Map<string, { hits: number; resetAt: number }>();
  return class MemoryRateLimitStore implements FastifyRateLimitStore {
    incr(
      key: string,
      callback: (error: Error | null, result?: { current: number; ttl: number }) => void,
      timeWindow: number,
    ): void {
      const now = Date.now();
      const window = windows.get(key);
      if (!window || window.resetAt <= now) {
        windows.set(key, { hits: 1, resetAt: now + timeWindow });
        callback(null, { current: 1, ttl: timeWindow });
        return;
      }
      window.hits += 1;
      callback(null, { current: window.hits, ttl: window.resetAt - now });
    }

    child(): FastifyRateLimitStore {
      return this;
    }
  };
}

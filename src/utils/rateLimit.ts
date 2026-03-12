// ─────────────────────────────────────────────────────────────
// RivalHQ — In-Memory Rate Limiter
// Sliding window per key (IP or user ID)
// ─────────────────────────────────────────────────────────────

const store = new Map<string, number[]>();

/**
 * Returns true if the request is allowed, false if rate-limited.
 * @param key       Identifier (e.g. IP address or user ID)
 * @param max       Maximum requests allowed in the window
 * @param windowMs  Window size in milliseconds
 */
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = store.get(key) ?? [];

  // Prune expired timestamps
  const valid = hits.filter((t) => now - t < windowMs);

  if (valid.length >= max) {
    store.set(key, valid);
    return false; // blocked
  }

  valid.push(now);
  store.set(key, valid);
  return true; // allowed
}

// Periodically clean up stale entries to prevent memory leak
setInterval(() => {
  const now = Date.now();
  for (const [key, hits] of store.entries()) {
    const valid = hits.filter((t) => now - t < 300_000); // 5 min TTL
    if (valid.length === 0) {
      store.delete(key);
    } else {
      store.set(key, valid);
    }
  }
}, 60_000).unref();

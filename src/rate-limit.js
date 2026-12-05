/**
 * Simple in-memory sliding-window rate limiter keyed by client/place identifier.
 */
export function createRateLimiter({ maxRequests = 30, windowMs = 60_000 } = {}) {
  const buckets = new Map();

  return function checkLimit(key, now = Date.now()) {
    const id = String(key || 'default');
    const cutoff = now - windowMs;
    const timestamps = (buckets.get(id) || []).filter((ts) => ts > cutoff);

    if (timestamps.length >= maxRequests) {
      buckets.set(id, timestamps);
      const retryAfterMs = Math.max(0, timestamps[0] + windowMs - now);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    timestamps.push(now);
    buckets.set(id, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - timestamps.length),
      retryAfterMs: 0,
    };
  };
}

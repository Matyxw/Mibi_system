import 'server-only';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const RATE_LIMIT_PRUNE_THRESHOLD = 500;
const RATE_LIMIT_MAX_ENTRIES = 2000;

export const pruneExpiredBuckets = (
  store: Map<string, RateLimitBucket>,
  now: number,
  maxEntries = RATE_LIMIT_MAX_ENTRIES
): number => {
  let removed = 0;
  for (const [k, bucket] of store.entries()) {
    if (now >= bucket.resetAt) {
      store.delete(k);
      removed += 1;
    }
  }
  if (store.size > maxEntries) {
    for (const k of store.keys()) {
      if (store.size <= maxEntries) break;
      store.delete(k);
      removed += 1;
    }
  }
  return removed;
};

const globalForRl = globalThis as unknown as {
  __mibiLoginRateLimit?: Map<string, RateLimitBucket>;
};

const getStore = (): Map<string, RateLimitBucket> => {
  if (!globalForRl.__mibiLoginRateLimit) {
    globalForRl.__mibiLoginRateLimit = new Map<string, RateLimitBucket>();
  }
  return globalForRl.__mibiLoginRateLimit;
};

export const checkLoginRateLimit = (ip: string, username: string): { allowed: boolean; retryAfterSec: number } => {
  const now = Date.now();
  const store = getStore();
  const keys = [`ip:${ip}`, `user:${username.toLowerCase()}`];

  for (const key of keys) {
    const bucket = store.get(key);
    if (bucket) {
      if (now >= bucket.resetAt) {
        store.delete(key);
      } else if (bucket.count >= MAX_ATTEMPTS) {
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
        };
      }
    }
  }
  return { allowed: true, retryAfterSec: 0 };
};

export const recordLoginFailure = (ip: string, username: string): void => {
  const now = Date.now();
  const store = getStore();
  if (store.size >= RATE_LIMIT_PRUNE_THRESHOLD) {
    pruneExpiredBuckets(store, now);
  }
  const keys = [`ip:${ip}`, `user:${username.toLowerCase()}`];

  for (const key of keys) {
    const bucket = store.get(key);
    if (!bucket || now >= bucket.resetAt) {
      store.set(key, { count: 1, resetAt: now + WINDOW_MS });
    } else {
      bucket.count += 1;
      store.set(key, bucket);
    }
  }
};

export const clearLoginRateLimit = (ip: string, username: string): void => {
  const store = getStore();
  store.delete(`ip:${ip}`);
  store.delete(`user:${username.toLowerCase()}`);
};

const getGenericRlStore = (): Map<string, RateLimitBucket> => {
  const g = globalThis as unknown as {
    __mibiGenericRateLimit?: Map<string, RateLimitBucket>;
  };
  if (!g.__mibiGenericRateLimit) {
    g.__mibiGenericRateLimit = new Map<string, RateLimitBucket>();
  }
  return g.__mibiGenericRateLimit;
};

export const checkBucketRateLimit = (
  keys: ReadonlyArray<string>,
  maxAttempts: number
): { allowed: boolean; retryAfterSec: number } => {
  const now = Date.now();
  const store = getGenericRlStore();
  for (const key of keys) {
    const bucket = store.get(key);
    if (!bucket) continue;
    if (now >= bucket.resetAt) {
      store.delete(key);
    } else if (bucket.count >= maxAttempts) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      };
    }
  }
  return { allowed: true, retryAfterSec: 0 };
};

export const recordBucketAttempt = (keys: ReadonlyArray<string>, windowMs: number): void => {
  const now = Date.now();
  const store = getGenericRlStore();
  if (store.size >= RATE_LIMIT_PRUNE_THRESHOLD) {
    pruneExpiredBuckets(store, now);
  }
  for (const key of keys) {
    const bucket = store.get(key);
    if (!bucket || now >= bucket.resetAt) {
      store.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      bucket.count += 1;
      store.set(key, bucket);
    }
  }
};

export const clearBucketAttempts = (keys: ReadonlyArray<string>): void => {
  const store = getGenericRlStore();
  for (const key of keys) {
    store.delete(key);
  }
};

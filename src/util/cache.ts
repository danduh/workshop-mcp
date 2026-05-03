import { currentParent } from "./langfuse.js";

interface Entry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Process-local TTL cache for upstream responses.
 *
 * In production you'd swap this for Redis (or similar) if you run multiple
 * server pods — each pod here has its own copy. For workshop purposes
 * in-memory is fine and demonstrates the pattern.
 */
const store = new Map<string, Entry<unknown>>();

export function get<T>(key: string): T | undefined {
  const entry = store.get(key) as Entry<T> | undefined;
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
}

export function put<T>(key: string, value: T, ttlMs: number): void {
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

/**
 * Wrap a producer with a TTL cache. On hit, emits a Langfuse event tagged
 * `cache:hit` (with the key); on miss, runs the producer and stores the
 * result, emitting `cache:miss`. Caller-friendly: same input, same output,
 * the cache is invisible to the producer.
 */
export async function memoize<T>(
  key: string,
  ttlMs: number,
  producer: () => Promise<T>,
): Promise<T> {
  const hit = get<T>(key);
  if (hit !== undefined) {
    currentParent()?.event({
      name: "cache:hit",
      input: { key, ttlMs },
    });
    return hit;
  }
  currentParent()?.event({
    name: "cache:miss",
    input: { key, ttlMs },
  });
  const value = await producer();
  put(key, value, ttlMs);
  return value;
}

export function size(): number {
  return store.size;
}

export function clear(): void {
  store.clear();
}

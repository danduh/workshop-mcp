import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { getTier } from "../auth/require-tier.js";

interface Bucket {
  tokens: number;
  refilledAt: number;
}

interface Limit {
  capacity: number;
  refillPerMs: number;
  label: string;
}

/**
 * Per-tier rate limits, expressed as a token-bucket. `capacity` is the burst
 * size; `refillPerMs` is the steady-state refill rate.
 *
 * | tier             | rate    |
 * |------------------|---------|
 * | premium          | 60/min  |
 * | basic            | 10/min  |
 * | unauthenticated  | 100/min | (stdio only — local trusted user)
 */
const LIMITS: Record<"basic" | "premium" | "unauthenticated", Limit> = {
  basic: { capacity: 10, refillPerMs: 10 / 60_000, label: "10/min" },
  premium: { capacity: 60, refillPerMs: 60 / 60_000, label: "60/min" },
  unauthenticated: { capacity: 100, refillPerMs: 100 / 60_000, label: "100/min" },
};

const buckets = new Map<string, Bucket>();

function consume(key: string, limit: Limit): { ok: true } | { ok: false; retryMs: number } {
  const now = Date.now();
  const existing = buckets.get(key);
  const bucket: Bucket = existing ?? { tokens: limit.capacity, refilledAt: now };
  if (!existing) buckets.set(key, bucket);

  const elapsedMs = now - bucket.refilledAt;
  const refilled = Math.min(limit.capacity, bucket.tokens + elapsedMs * limit.refillPerMs);
  bucket.tokens = refilled;
  bucket.refilledAt = now;

  if (bucket.tokens < 1) {
    const retryMs = Math.ceil((1 - bucket.tokens) / limit.refillPerMs);
    return { ok: false, retryMs };
  }
  bucket.tokens -= 1;
  return { ok: true };
}

/**
 * Resolve the right key + limit for the active session and consume one token.
 */
export function checkRateLimit(
  authInfo: AuthInfo | undefined,
): { ok: true } | { ok: false; reason: string } {
  const tier = getTier(authInfo);
  const limit = LIMITS[tier];

  const key = authInfo
    ? `bearer:${authInfo.token}`
    : "stdio:local"; // single bucket shared by the local stdio session

  const result = consume(key, limit);
  if (result.ok) return { ok: true };

  return {
    ok: false,
    reason:
      `Rate limit exceeded (${limit.label} for tier '${tier}'). ` +
      `Retry in ~${Math.ceil(result.retryMs / 100) / 10}s.`,
  };
}

export function bucketCount(): number {
  return buckets.size;
}

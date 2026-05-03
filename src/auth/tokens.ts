import "dotenv/config";

export type Tier = "basic" | "premium";

export interface TokenInfo {
  token: string;
  user: string;
  tier: Tier;
}

/**
 * Parse `WORKSHOP_TOKENS` env into a token → info map.
 *
 * Format: `token:user:tier,token:user:tier,…`
 * Example: `WORKSHOP_TOKENS=workshop-basic:alice:basic,workshop-premium:bob:premium`
 *
 * Real-world: replace this with a JWT verifier or a database lookup. The
 * shape that flows downstream (TokenInfo → SDK AuthInfo) is what matters,
 * not how we look it up.
 */
function parseTokens(raw: string): Map<string, TokenInfo> {
  const map = new Map<string, TokenInfo>();
  if (!raw.trim()) return map;
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const [token, user, tier] = trimmed.split(":");
    if (!token || !user || !tier) {
      console.error(`[auth] skipping malformed WORKSHOP_TOKENS entry: ${entry}`);
      continue;
    }
    if (tier !== "basic" && tier !== "premium") {
      console.error(`[auth] skipping entry with unknown tier "${tier}": ${entry}`);
      continue;
    }
    map.set(token, { token, user, tier });
  }
  return map;
}

const tokens = parseTokens(process.env.WORKSHOP_TOKENS ?? "");

if (tokens.size === 0) {
  console.error("[auth] WORKSHOP_TOKENS empty — every HTTP request will return 401. Set tokens in .env to use HTTP.");
} else {
  console.error(`[auth] loaded ${tokens.size} token(s): ${[...tokens.values()].map((t) => `${t.user}/${t.tier}`).join(", ")}`);
}

export function lookupToken(token: string): TokenInfo | undefined {
  return tokens.get(token);
}

export function tokenCount(): number {
  return tokens.size;
}

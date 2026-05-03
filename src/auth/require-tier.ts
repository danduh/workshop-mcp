import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { Tier } from "./tokens.js";

export function getTier(authInfo: AuthInfo | undefined): Tier | "unauthenticated" {
  if (!authInfo) return "unauthenticated";
  const t = authInfo.extra?.["tier"];
  return t === "basic" || t === "premium" ? t : "unauthenticated";
}

/**
 * Tier check used by tool handlers.
 *
 * Treatment of `unauthenticated` (no `authInfo` at all): we treat it as
 * **fully trusted** because that's the stdio case — whoever launched the
 * server process is the operator. The HTTP path always has authInfo set
 * (the bearer middleware rejects unauth requests before the SDK runs the
 * handler), so this branch only fires for stdio.
 */
export function requireTier(
  authInfo: AuthInfo | undefined,
  required: Tier,
): { ok: true } | { ok: false; reason: string } {
  const have = getTier(authInfo);

  if (have === "unauthenticated") {
    // stdio: no auth context, trusted local user, all tiers granted.
    return { ok: true };
  }

  if (required === "basic") {
    return { ok: true }; // basic and premium both satisfy basic
  }

  // required === "premium"
  if (have === "premium") return { ok: true };

  return {
    ok: false,
    reason: `This tool requires the 'premium' tier. Your token resolves to '${have}'.`,
  };
}

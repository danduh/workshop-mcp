import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { getTier } from "./require-tier.js";

/**
 * Tools that require the `premium` tier. Listed here so the gating policy
 * lives in one place — the in-handler `requireTier(...)` check inside each
 * tool is the second line of defence (defence-in-depth).
 */
const PREMIUM_TOOLS = new Set(["get_near_earth_objects", "get_neo_history"]);

interface RegisteredToolLike {
  enabled?: boolean;
  disable?: () => void;
}

/**
 * Hide premium-only tools from `tools/list` for basic clients. Implemented
 * via the SDK's `RegisteredTool.disable()` method.
 *
 * We reach into the SDK's internal `_registeredTools` map. That field isn't
 * part of the public API so a future SDK version may rename it — if your
 * basic clients suddenly start seeing premium tools again, check this name.
 */
export function applyTierGating(server: McpServer, authInfo?: AuthInfo): void {
  const tier = getTier(authInfo);

  // Premium and unauthenticated (= stdio = trusted local) see everything.
  if (tier === "premium" || tier === "unauthenticated") return;

  const registry = (
    server as unknown as { _registeredTools?: Record<string, RegisteredToolLike> }
  )._registeredTools;
  if (!registry) return;

  for (const name of PREMIUM_TOOLS) {
    const reg = registry[name];
    reg?.disable?.();
  }
}

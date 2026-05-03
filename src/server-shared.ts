import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { registerAllTools } from "./tools/index.js";
import { registerAllResources } from "./resources/index.js";
import { registerAllPrompts } from "./prompts/index.js";
import { shutdown as shutdownLangfuse } from "./util/langfuse.js";
import { applyTierGating } from "./auth/tool-gating.js";

/**
 * Build a fully-configured `McpServer` with every tool, resource, and prompt
 * registered. Used by both the stdio entry (`server.ts`) and the HTTP entry
 * (`server-http.ts`) so the protocol surface is identical regardless of
 * transport.
 *
 * If `authInfo` is provided (HTTP path), tier gating is applied — basic
 * clients won't see premium-only tools in `tools/list`. Stdio passes
 * `undefined` and gets the full toolset.
 *
 * For HTTP in stateful mode, each session gets its own `McpServer` instance.
 */
export function createServer(authInfo?: AuthInfo): McpServer {
  const server = new McpServer({
    name: "workshop-mcp",
    version: "1.0.0",
  });

  registerAllTools(server);
  registerAllResources(server);
  registerAllPrompts(server);

  applyTierGating(server, authInfo);

  return server;
}

/**
 * Wire SIGINT/SIGTERM to flush Langfuse before exit. Idempotent; call once
 * from the entry point.
 */
export function attachShutdownHandlers(): void {
  const gracefulExit = async (signal: string): Promise<void> => {
    console.error(`[workshop-mcp] ${signal} — flushing telemetry`);
    try {
      await shutdownLangfuse();
    } catch (err) {
      console.error(`[workshop-mcp] langfuse shutdown failed: ${String(err)}`);
    }
    process.exit(0);
  };
  process.on("SIGINT", () => void gracefulExit("SIGINT"));
  process.on("SIGTERM", () => void gracefulExit("SIGTERM"));
}

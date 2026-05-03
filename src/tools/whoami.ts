import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { instrumentTool } from "../util/langfuse.js";

export function register(server: McpServer): void {
  server.registerTool(
    "whoami",
    {
      title: "Who am I?",
      description:
        "Reports the authenticated identity for this MCP session — user, tier, scopes. " +
        "On stdio (no auth) reports 'unauthenticated, trusted local'. " +
        "Useful for confirming bearer-token plumbing works.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    instrumentTool("whoami", async (_args, extra) => {
      const auth = extra?.authInfo as
        | { clientId?: string; scopes?: string[]; extra?: { tier?: string } }
        | undefined;

      if (!auth) {
        return {
          content: [
            {
              type: "text",
              text: "unauthenticated — running over stdio, treated as fully trusted local user.",
            },
          ],
        };
      }

      const lines = [
        `Authenticated as **${auth.clientId ?? "(unknown)"}**`,
        `Tier:    ${auth.extra?.tier ?? "(unset)"}`,
        `Scopes:  ${auth.scopes?.join(", ") ?? "(none)"}`,
      ];
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }),
  );
}

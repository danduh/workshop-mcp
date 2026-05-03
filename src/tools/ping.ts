import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { instrumentTool } from "../util/langfuse.js";

export function register(server: McpServer): void {
  server.registerTool(
    "ping",
    {
      title: "Ping",
      description:
        "Health-check tool. Returns the current server time and process uptime — useful for confirming the MCP connection is live.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    instrumentTool("ping", async () => ({
      content: [
        {
          type: "text",
          text: `pong @ ${new Date().toISOString()} (uptime ${process.uptime().toFixed(1)}s)`,
        },
      ],
    })),
  );
}

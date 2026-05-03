import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({
  name: "workshop-mcp",
  version: "0.1.0",
});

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
  async () => ({
    content: [
      {
        type: "text",
        text: `pong @ ${new Date().toISOString()} (uptime ${process.uptime().toFixed(1)}s)`,
      },
    ],
  }),
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Anything written to stdout is interpreted as a JSON-RPC message by the
  // client. All server logging must go to stderr.
  console.error("[workshop-mcp] connected via stdio");
}

main().catch((err: unknown) => {
  console.error("[workshop-mcp] fatal:", err);
  process.exit(1);
});

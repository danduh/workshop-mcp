import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAllTools } from "./tools/index.js";
import { registerAllResources } from "./resources/index.js";

const server = new McpServer({
  name: "workshop-mcp",
  version: "0.4.0",
});

registerAllTools(server);
registerAllResources(server);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[workshop-mcp] connected via stdio");
}

main().catch((err: unknown) => {
  console.error("[workshop-mcp] fatal:", err);
  process.exit(1);
});

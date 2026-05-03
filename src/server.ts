import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { attachShutdownHandlers, createServer } from "./server-shared.js";

attachShutdownHandlers();

const server = createServer();

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[workshop-mcp] connected via stdio");
}

main().catch((err: unknown) => {
  console.error("[workshop-mcp] fatal:", err);
  process.exit(1);
});

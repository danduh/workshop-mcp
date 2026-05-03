import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAllTools } from "./tools/index.js";
import { registerAllResources } from "./resources/index.js";
import { registerAllPrompts } from "./prompts/index.js";
import { shutdown as shutdownLangfuse } from "./util/langfuse.js";

const server = new McpServer({
  name: "workshop-mcp",
  version: "0.6.0",
});

registerAllTools(server);
registerAllResources(server);
registerAllPrompts(server);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[workshop-mcp] connected via stdio");
}

// Flush pending Langfuse traces before exiting. Stdio clients (Inspector,
// VSCode) typically just kill the child process — the SIGTERM path is the
// only window we have to flush.
async function gracefulExit(signal: string): Promise<void> {
  console.error(`[workshop-mcp] ${signal} — flushing telemetry`);
  try {
    await shutdownLangfuse();
  } catch (err) {
    console.error(`[workshop-mcp] langfuse shutdown failed: ${String(err)}`);
  }
  process.exit(0);
}
process.on("SIGINT", () => void gracefulExit("SIGINT"));
process.on("SIGTERM", () => void gracefulExit("SIGTERM"));

main().catch((err: unknown) => {
  console.error("[workshop-mcp] fatal:", err);
  process.exit(1);
});

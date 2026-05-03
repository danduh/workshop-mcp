import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as ping from "./ping.js";
import * as apod from "./apod.js";
import * as imageSearch from "./image-search.js";
import * as nearEarthObjects from "./near-earth-objects.js";
import * as neoHistory from "./neo-history.js";
import * as whoami from "./whoami.js";
import * as summarizeApod from "./summarize-apod.js";
import * as saveApod from "./save-apod.js";

/**
 * Register every tool the server exposes.
 *
 * Each tool module follows the same shape: a single exported `register(server)`
 * function that calls `server.registerTool(...)`. To add a new tool, drop a
 * file in this directory and add one line below.
 */
export function registerAllTools(server: McpServer): void {
  ping.register(server);
  apod.register(server);
  imageSearch.register(server);
  nearEarthObjects.register(server);
  neoHistory.register(server);
  whoami.register(server);
  summarizeApod.register(server);
  saveApod.register(server);
}

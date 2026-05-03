import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as missions from "./missions.js";
import * as imageById from "./image-by-id.js";
import * as epicByDate from "./epic-by-date.js";

/**
 * Register every resource the server exposes.
 *
 * Same shape as `src/tools/index.ts`: each module has a single `register(server)`
 * export. Static resources call `server.registerResource(name, uri, ...)`;
 * templated resources pass a `ResourceTemplate` instead of a plain URI.
 */
export function registerAllResources(server: McpServer): void {
  missions.register(server);
  imageById.register(server);
  epicByDate.register(server);
}

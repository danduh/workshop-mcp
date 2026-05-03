import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as explainApod from "./explain-apod.js";
import * as asteroidBriefing from "./asteroid-briefing.js";
import * as compareMissions from "./compare-missions.js";

/**
 * Register every prompt the server exposes.
 *
 * Each module follows the same shape as tools and resources: a single
 * `register(server)` export. Adding a prompt is two lines: a new file
 * under `src/prompts/` and one line below.
 */
export function registerAllPrompts(server: McpServer): void {
  explainApod.register(server);
  asteroidBriefing.register(server);
  compareMissions.register(server);
}

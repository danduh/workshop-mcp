import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { missions } from "../data/missions.js";

export function register(server: McpServer): void {
  server.registerResource(
    "missions",
    "nasa://missions",
    {
      title: "NASA missions catalog",
      description:
        "Curated catalog of notable NASA (and partner-agency) missions with status, launch date, and a one-line description. " +
        "Useful as background context when answering questions about specific missions. " +
        "Same data is used by the `compare_missions` prompt's autocompletion.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({ count: missions.length, missions }, null, 2),
        },
      ],
    }),
  );
}

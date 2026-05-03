import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getEpicAvailableDates, getEpicForDate } from "../nasa/client.js";

const RECENT_DATES_TO_LIST = 7;

export function register(server: McpServer): void {
  server.registerResource(
    "epic-by-date",
    new ResourceTemplate("nasa://epic/{date}", {
      list: async () => {
        // EPIC has thousands of dates; expose the 7 most recent as
        // discoverable resources so clients can pick one without guessing.
        const dates = await getEpicAvailableDates();
        const recent = dates.slice(0, RECENT_DATES_TO_LIST);
        return {
          resources: recent.map((date) => ({
            uri: `nasa://epic/${date}`,
            name: `EPIC ${date}`,
            description: `EPIC full-disk Earth imagery captured on ${date} (UTC).`,
            mimeType: "application/json",
          })),
        };
      },
    }),
    {
      title: "EPIC Earth imagery — by date",
      description:
        "Full-disk Earth imagery from the EPIC instrument on the DSCOVR satellite at L1, indexed by date (YYYY-MM-DD). " +
        "Each entry includes capture timestamp, image identifier, sub-spacecraft coordinates, and the raw image filename.",
      mimeType: "application/json",
    },
    async (uri, { date }) => {
      const d = String(date);
      const items = await getEpicForDate(d);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ date: d, count: items.length, items }, null, 2),
          },
        ],
      };
    },
  );
}

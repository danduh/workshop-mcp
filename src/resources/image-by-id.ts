import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getImageDetails } from "../nasa/client.js";

export function register(server: McpServer): void {
  server.registerResource(
    "image-by-id",
    new ResourceTemplate("nasa://images/{nasa_id}", {
      // ~140k items in the library — listing all of them isn't useful.
      // The matching `search_nasa_images` tool is the discovery path; this
      // resource is for fetching a *known* item.
      list: undefined,
    }),
    {
      title: "NASA Image Library item",
      description:
        "Metadata + asset URLs for a single NASA Image Library item, addressed by its `nasa_id` (e.g., 'PIA07081'). " +
        "Use this when you already know the id (often via `search_nasa_images`) and want full asset details.",
      mimeType: "application/json",
    },
    async (uri, { nasa_id }) => {
      const id = String(nasa_id);
      const details = await getImageDetails(id);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(details, null, 2),
          },
        ],
      };
    },
  );
}

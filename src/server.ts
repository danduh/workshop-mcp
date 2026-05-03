import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getApod, NasaApiError } from "./nasa/client.js";

const server = new McpServer({
  name: "workshop-mcp",
  version: "0.2.0",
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

server.registerTool(
  "get_apod",
  {
    title: "NASA Astronomy Picture of the Day",
    description:
      "Fetch NASA's Astronomy Picture of the Day. Returns the title, explanation, source URL, and (when available) the image itself. " +
      "Use this when the user asks about today's space picture, a specific date's APOD, or wants imagery to accompany an explanation.",
    inputSchema: {
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
        .optional()
        .describe("APOD date in YYYY-MM-DD (UTC). Defaults to today. Earliest accepted: 1995-06-16."),
      hd: z
        .boolean()
        .optional()
        .describe("Embed the high-resolution image instead of the standard one. Larger payload."),
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  async ({ date, hd }) => {
    let apod;
    try {
      apod = await getApod({ date, hd });
    } catch (err) {
      const message =
        err instanceof NasaApiError
          ? `NASA API ${err.status}: ${(err.body ?? "").slice(0, 300) || err.message}`
          : err instanceof Error
            ? err.message
            : String(err);
      return {
        isError: true,
        content: [{ type: "text", text: message }],
      };
    }

    const sourceUrl = hd && apod.hdurl ? apod.hdurl : apod.url;
    const summary = [
      `**${apod.title}** — ${apod.date}`,
      "",
      apod.explanation,
      "",
      `Source: ${sourceUrl}`,
      apod.copyright ? `Copyright: ${apod.copyright}` : null,
      apod.media_type === "video" ? "Note: today's APOD is a video — no image embedded." : null,
    ]
      .filter((line): line is string => line !== null)
      .join("\n");

    const content: Array<
      | { type: "text"; text: string }
      | { type: "image"; data: string; mimeType: string }
    > = [{ type: "text", text: summary }];

    if (apod.media_type === "image") {
      try {
        const imgRes = await fetch(sourceUrl);
        const mimeType = imgRes.headers.get("content-type") ?? "";
        if (imgRes.ok && mimeType.startsWith("image/")) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          content.push({
            type: "image",
            data: buf.toString("base64"),
            mimeType,
          });
        }
      } catch {
        // Embedding the image is best-effort — the text result still contains
        // the URL, so the client/LLM can fall back to fetching it directly.
      }
    }

    return { content };
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[workshop-mcp] connected via stdio");
}

main().catch((err: unknown) => {
  console.error("[workshop-mcp] fatal:", err);
  process.exit(1);
});

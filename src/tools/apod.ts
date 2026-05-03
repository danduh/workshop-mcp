import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getApod } from "../nasa/client.js";
import { toolError } from "../util/tool-error.js";
import { instrumentTool } from "../util/langfuse.js";

export function register(server: McpServer): void {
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
    instrumentTool("get_apod", async ({ date, hd }) => {
      let apod;
      try {
        apod = await getApod({ date, hd });
      } catch (err) {
        return toolError(err);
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
          // Image embedding is best-effort — text result still has the URL.
        }
      }

      return { content };
    }),
  );
}

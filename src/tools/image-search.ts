import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { searchImages, type ImageSearchItem } from "../nasa/client.js";
import { toolError } from "../util/tool-error.js";
import { instrumentTool } from "../util/langfuse.js";

const MAX_RESULTS_LISTED = 10;
const MAX_EMBEDDED_IMAGES = 3;

export function register(server: McpServer): void {
  server.registerTool(
    "search_nasa_images",
    {
      title: "NASA Image and Video Library — search",
      description:
        "Search NASA's Image and Video Library across ~140k items (photos, videos, audio). " +
        `Returns metadata for the top ${MAX_RESULTS_LISTED} matches and embeds the first ${MAX_EMBEDDED_IMAGES} images. ` +
        "Use this when the user asks for NASA imagery on a topic (Mars, ISS, Hubble, etc.), " +
        "wants historical photos, or asks 'show me a picture of X'.",
      inputSchema: {
        query: z
          .string()
          .min(1)
          .describe("Search keywords. Example: 'mars rover', 'hubble nebula', 'apollo 11'."),
        media_type: z
          .enum(["image", "video", "audio"])
          .optional()
          .describe("Restrict to a single media type. Defaults to all."),
        year_start: z
          .string()
          .regex(/^\d{4}$/, "year_start must be a 4-digit year")
          .optional()
          .describe("Earliest year to include, e.g. '1969'."),
        year_end: z
          .string()
          .regex(/^\d{4}$/, "year_end must be a 4-digit year")
          .optional()
          .describe("Latest year to include, e.g. '2024'."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    instrumentTool("search_nasa_images", async ({ query, media_type, year_start, year_end }) => {
      let response;
      try {
        response = await searchImages({
          q: query,
          media_type,
          year_start,
          year_end,
          page_size: MAX_RESULTS_LISTED,
        });
      } catch (err) {
        return toolError(err);
      }

      const items = response.collection.items.slice(0, MAX_RESULTS_LISTED);
      const totalHits = response.collection.metadata?.total_hits ?? items.length;

      if (items.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `No NASA media found for "${query}"${
                year_start || year_end ? ` (${year_start ?? "..."}–${year_end ?? "..."})` : ""
              }. Try a broader query.`,
            },
          ],
        };
      }

      const lines = [
        `**NASA Image Library — "${query}"** — ${totalHits.toLocaleString("en-US")} total hits, showing ${items.length}.`,
        "",
        ...items.map((item, i) => formatItem(item, i + 1)),
        "",
        `Embedding the first ${Math.min(items.length, MAX_EMBEDDED_IMAGES)} preview images below.`,
      ];

      const content: Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mimeType: string }
      > = [{ type: "text", text: lines.join("\n") }];

      const imageFetches = await Promise.all(
        items
          .slice(0, MAX_EMBEDDED_IMAGES)
          .map((item) => previewUrl(item))
          .map(async (url): Promise<{ data: string; mimeType: string } | null> => {
            if (!url) return null;
            try {
              const res = await fetch(url);
              if (!res.ok) return null;
              const mimeType = res.headers.get("content-type") ?? "";
              if (!mimeType.startsWith("image/")) return null;
              const buf = Buffer.from(await res.arrayBuffer());
              return { data: buf.toString("base64"), mimeType };
            } catch {
              return null;
            }
          }),
      );
      for (const img of imageFetches) {
        if (img) content.push({ type: "image", ...img });
      }

      return { content };
    }),
  );
}

function formatItem(item: ImageSearchItem, n: number): string {
  const data = item.data[0];
  if (!data) return `${n}. (malformed item)`;
  const date = data.date_created.slice(0, 10);
  const desc = data.description ? truncate(data.description, 120) : "";
  return `${n}. \`${data.nasa_id}\` (${data.media_type}) — ${date} — **${data.title}**${desc ? `\n   ${desc}` : ""}`;
}

function previewUrl(item: ImageSearchItem): string | undefined {
  return item.links?.find((l) => l.rel === "preview")?.href;
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…";
}

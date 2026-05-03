import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getApod } from "../nasa/client.js";

export function register(server: McpServer): void {
  server.registerPrompt(
    "explain_apod_for_kids",
    {
      title: "Explain the APOD to a 10-year-old",
      description:
        "Fetches NASA's Astronomy Picture of the Day for a date and produces a prompt asking the model " +
        "to explain it for a curious 10-year-old. The image data is fetched server-side and embedded in " +
        "the prompt — the model receives both the explanation text and (when available) the picture itself.",
      argsSchema: {
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
          .optional()
          .describe("APOD date in YYYY-MM-DD. Defaults to today."),
      },
    },
    async ({ date }) => {
      const apod = await getApod({ date });

      const intro = `I'm 10 years old. NASA's Astronomy Picture of the Day for ${apod.date} is "${apod.title}". ` +
        `Here's the official caption:\n\n${apod.explanation}\n\n` +
        `Re-explain it to me in three short paragraphs using simple words. ` +
        `Pick one or two analogies a kid would understand (cars, pizza, school, animals…). ` +
        `End with one weird, surprising fact and one question I could ask my teacher.`;

      const messages: Array<{
        role: "user";
        content:
          | { type: "text"; text: string }
          | { type: "image"; data: string; mimeType: string };
      }> = [
        {
          role: "user",
          content: { type: "text", text: intro },
        },
      ];

      // Best-effort image embedding so a vision-capable model can see what it's
      // explaining. Failure is non-fatal — text is enough for the model to work with.
      if (apod.media_type === "image") {
        try {
          const res = await fetch(apod.url);
          const mimeType = res.headers.get("content-type") ?? "";
          if (res.ok && mimeType.startsWith("image/")) {
            const buf = Buffer.from(await res.arrayBuffer());
            messages.push({
              role: "user",
              content: { type: "image", data: buf.toString("base64"), mimeType },
            });
          }
        } catch {
          // ignore — text-only is fine
        }
      }

      return {
        description: `APOD for ${apod.date}: ${apod.title}`,
        messages,
      };
    },
  );
}

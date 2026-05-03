import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CreateMessageResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { getApod } from "../nasa/client.js";
import { toolError } from "../util/tool-error.js";
import { instrumentTool } from "../util/langfuse.js";

export function register(server: McpServer): void {
  server.registerTool(
    "summarize_apod",
    {
      title: "Summarize APOD via the client's LLM",
      description:
        "Fetches NASA's APOD for a date and asks the *client's* LLM to summarize it. " +
        "Demonstrates 'sampling' — the server requests inference, the client provides it (chooses the model, " +
        "pays the tokens, can require user approval). Use this when the work needs an LLM but you don't want to " +
        "ship API keys with the server.",
      inputSchema: {
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
          .optional()
          .describe("APOD date in YYYY-MM-DD. Defaults to today."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    instrumentTool("summarize_apod", async ({ date }, extra) => {
      let apod;
      try {
        apod = await getApod({ date });
      } catch (err) {
        return toolError(err);
      }

      try {
        const result = await extra.sendRequest(
          {
            method: "sampling/createMessage",
            params: {
              messages: [
                {
                  role: "user",
                  content: {
                    type: "text",
                    text:
                      `Summarize this Astronomy Picture of the Day in exactly two short sentences. ` +
                      `Be concrete and avoid repeating the title.\n\n` +
                      `Title: ${apod.title}\n\n${apod.explanation}`,
                  },
                },
              ],
              systemPrompt: "You are a science writer. Be concise and concrete.",
              maxTokens: 200,
              temperature: 0.3,
            },
          },
          CreateMessageResultSchema,
        );

        const c = result.content as { type?: string; text?: string };
        const summary = c.type === "text" && c.text ? c.text.trim() : "(non-text response)";

        return {
          content: [
            {
              type: "text",
              text: [
                `**${apod.title}** — ${apod.date}`,
                "",
                `Summary via client LLM (${result.model}, stop reason: ${result.stopReason}):`,
                "",
                summary,
              ].join("\n"),
            },
          ],
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return toolError(
          new Error(
            `Client did not fulfil sampling request — likely the client doesn't advertise the 'sampling' ` +
              `capability or the user declined. Original error: ${reason}`,
          ),
        );
      }
    }),
  );
}

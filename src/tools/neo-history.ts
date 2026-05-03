import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ElicitResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { getNeoFeed, type NearEarthObject } from "../nasa/client.js";
import { toolError } from "../util/tool-error.js";
import { instrumentTool } from "../util/langfuse.js";
import { requireTier } from "../auth/require-tier.js";

const ELICIT_THRESHOLD_WEEKS = 4;

const MAX_WEEKS = 12;
const MS_PER_DAY = 86_400_000;

export function register(server: McpServer): void {
  server.registerTool(
    "get_neo_history",
    {
      title: "Near-Earth Objects — multi-week aggregation",
      description:
        `Fetch near-Earth-object data across up to ${MAX_WEEKS} consecutive weeks and aggregate. ` +
        "NASA's NEO feed caps each call at 7 days, so this tool makes one HTTP call per week, " +
        "emitting progress notifications between calls and respecting cancellation.",
      inputSchema: {
        start_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "start_date must be YYYY-MM-DD")
          .describe("First day of the first 7-day window."),
        num_weeks: z
          .number()
          .int()
          .min(1)
          .max(MAX_WEEKS)
          .describe(`Number of consecutive 7-day windows to fetch (1–${MAX_WEEKS}).`),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    instrumentTool("get_neo_history", async ({ start_date, num_weeks }, extra) => {
      const tier = requireTier(extra?.authInfo, "premium");
      if (!tier.ok) return toolError(new Error(tier.reason));

      // Elicit explicit confirmation for long jobs. If the client doesn't
      // support elicitation we proceed without asking (degrade gracefully).
      if (num_weeks > ELICIT_THRESHOLD_WEEKS) {
        try {
          const elicit = await extra.sendRequest(
            {
              method: "elicitation/create",
              params: {
                message: `This will fetch ${num_weeks} weeks of NEO data — that's ${num_weeks} chained calls to NASA. Proceed?`,
                requestedSchema: {
                  type: "object",
                  properties: {
                    confirmed: {
                      type: "boolean",
                      title: "Proceed with multi-week fetch?",
                      description: `${num_weeks} sequential NASA calls; could take 10+ seconds.`,
                      default: false,
                    },
                  },
                },
              },
            },
            ElicitResultSchema,
          );
          if (elicit.action !== "accept" || elicit.content?.confirmed !== true) {
            return toolError(
              new Error(`User ${elicit.action}ed the ${num_weeks}-week fetch.`),
            );
          }
        } catch (err) {
          console.error(
            `[neo-history] elicitation unsupported, proceeding: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      const startMs = Date.parse(start_date);
      if (Number.isNaN(startMs)) {
        return toolError(new Error(`Invalid start_date: ${start_date}`));
      }

      const progressToken = extra._meta?.progressToken;
      const sendProgress = async (progress: number, message: string): Promise<void> => {
        if (progressToken !== undefined) {
          await extra.sendNotification({
            method: "notifications/progress",
            params: { progressToken, progress, total: num_weeks, message },
          });
        }
      };

      let totalCount = 0;
      let hazardousCount = 0;
      let largestM = 0;
      let closest: { name: string; miss_km: number; date: string } | null = null;

      for (let w = 0; w < num_weeks; w++) {
        if (extra.signal.aborted) {
          return toolError(
            new Error(`Cancelled after ${w} of ${num_weeks} weeks. Partial results discarded.`),
          );
        }

        const weekStart = new Date(startMs + w * 7 * MS_PER_DAY);
        const weekEnd = new Date(startMs + (w * 7 + 6) * MS_PER_DAY);
        const sd = weekStart.toISOString().slice(0, 10);
        const ed = weekEnd.toISOString().slice(0, 10);

        await sendProgress(w, `Fetching week ${w + 1}/${num_weeks} (${sd} → ${ed})`);

        let feed;
        try {
          feed = await getNeoFeed({ start_date: sd, end_date: ed }, { signal: extra.signal });
        } catch (err) {
          return toolError(err);
        }

        totalCount += feed.element_count;
        for (const list of Object.values(feed.near_earth_objects)) {
          for (const neo of list as NearEarthObject[]) {
            if (neo.is_potentially_hazardous_asteroid) hazardousCount++;
            const dia = neo.estimated_diameter.meters.estimated_diameter_max;
            if (dia > largestM) largestM = dia;
            const ca = neo.close_approach_data[0];
            if (ca) {
              const missKm = Number(ca.miss_distance.kilometers);
              if (
                !Number.isNaN(missKm) &&
                (closest === null || missKm < closest.miss_km)
              ) {
                closest = {
                  name: neo.name,
                  miss_km: missKm,
                  date: ca.close_approach_date,
                };
              }
            }
          }
        }
      }

      await sendProgress(num_weeks, `Done — ${num_weeks} weeks aggregated.`);

      const text = [
        `**NEO history** — ${num_weeks} week${num_weeks > 1 ? "s" : ""} starting ${start_date}`,
        `Total objects: ${totalCount}`,
        `Hazardous count: ${hazardousCount}`,
        `Largest: ${largestM.toFixed(0)} m (upper-bound diameter)`,
        closest
          ? `Closest approach: **${closest.name}** at ${Math.round(closest.miss_km).toLocaleString("en-US")} km on ${closest.date}`
          : "No close approaches in window.",
      ].join("\n");

      return { content: [{ type: "text", text }] };
    }),
  );
}

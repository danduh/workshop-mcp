import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getNeoFeed, type NearEarthObject } from "../nasa/client.js";
import { toolError } from "../util/tool-error.js";
import { instrumentTool } from "../util/langfuse.js";
import { requireTier } from "../auth/require-tier.js";

const MAX_RANGE_DAYS = 7; // NASA's hard limit on /neo/rest/v1/feed

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export function register(server: McpServer): void {
  server.registerTool(
    "get_near_earth_objects",
    {
      title: "Near-Earth Objects",
      description:
        "List asteroids approaching Earth in a date range (max 7 days). Returns a summary of count, " +
        "hazardous-asteroid count, the largest object, and the closest miss in the window. " +
        "Use this when the user asks about asteroid risk, what's flying past Earth this week, " +
        "or wants a briefing on near-Earth objects.",
      inputSchema: {
        start_date: dateSchema.describe("Start of window, YYYY-MM-DD."),
        end_date: dateSchema.describe(
          `End of window, YYYY-MM-DD. Must be within ${MAX_RANGE_DAYS} days of start_date.`,
        ),
      },
      outputSchema: {
        total_count: z.number().int().describe("Total NEOs in the window."),
        hazardous_count: z
          .number()
          .int()
          .describe("How many are flagged as potentially hazardous asteroids."),
        largest_diameter_m: z
          .number()
          .describe("Maximum estimated diameter (upper bound) in metres across all objects in the window."),
        closest_object: z
          .object({
            name: z.string(),
            miss_distance_km: z.number(),
            is_hazardous: z.boolean(),
            approach_date: z.string(),
            velocity_kms: z.number(),
          })
          .nullable()
          .describe("The single closest approach in the window, or null if no objects."),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    instrumentTool("get_near_earth_objects", async ({ start_date, end_date }, extra) => {
      const tier = requireTier(extra?.authInfo, "premium");
      if (!tier.ok) return toolError(new Error(tier.reason));

      const startMs = Date.parse(start_date);
      const endMs = Date.parse(end_date);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
        return toolError(new Error("start_date and end_date must be valid dates"));
      }
      if (endMs < startMs) {
        return toolError(new Error("end_date must be on or after start_date"));
      }
      const days = (endMs - startMs) / 86_400_000;
      if (days > MAX_RANGE_DAYS - 1) {
        // NASA's API counts inclusive: 0..6 = 7 days. We allow up to 6 days of delta.
        return toolError(
          new Error(
            `Date range too large (${days + 1} days). NASA limits the NEO feed to ${MAX_RANGE_DAYS} days; pick a tighter window.`,
          ),
        );
      }

      let feed;
      try {
        feed = await getNeoFeed({ start_date, end_date });
      } catch (err) {
        return toolError(err);
      }

      const allNeos: NearEarthObject[] = Object.values(feed.near_earth_objects).flat();

      let hazardousCount = 0;
      let largestDiameterM = 0;
      let closestObject: {
        name: string;
        miss_distance_km: number;
        is_hazardous: boolean;
        approach_date: string;
        velocity_kms: number;
      } | null = null;

      for (const neo of allNeos) {
        if (neo.is_potentially_hazardous_asteroid) hazardousCount += 1;
        const dia = neo.estimated_diameter.meters.estimated_diameter_max;
        if (dia > largestDiameterM) largestDiameterM = dia;
        for (const approach of neo.close_approach_data) {
          const missKm = Number(approach.miss_distance.kilometers);
          if (
            !Number.isNaN(missKm) &&
            (closestObject === null || missKm < closestObject.miss_distance_km)
          ) {
            closestObject = {
              name: neo.name,
              miss_distance_km: missKm,
              is_hazardous: neo.is_potentially_hazardous_asteroid,
              approach_date: approach.close_approach_date,
              velocity_kms: Number(approach.relative_velocity.kilometers_per_second),
            };
          }
        }
      }

      const structuredContent = {
        total_count: feed.element_count,
        hazardous_count: hazardousCount,
        largest_diameter_m: largestDiameterM,
        closest_object: closestObject,
      };

      const text = closestObject
        ? [
            `**Near-Earth Objects** ${start_date} → ${end_date}`,
            `${feed.element_count} objects, ${hazardousCount} flagged hazardous.`,
            `Largest: ${largestDiameterM.toFixed(1)} m diameter (upper bound).`,
            "",
            `Closest approach: **${closestObject.name}**`,
            `  ${Math.round(closestObject.miss_distance_km).toLocaleString("en-US")} km on ${closestObject.approach_date}`,
            `  ${closestObject.velocity_kms.toFixed(2)} km/s${closestObject.is_hazardous ? " — flagged hazardous" : ""}`,
          ].join("\n")
        : `No near-Earth objects between ${start_date} and ${end_date}.`;

      return {
        content: [{ type: "text", text }],
        structuredContent,
      };
    }),
  );
}

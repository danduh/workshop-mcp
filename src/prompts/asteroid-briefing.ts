import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getNeoFeed, type NearEarthObject } from "../nasa/client.js";

const WINDOW_DAYS = 7;

export function register(server: McpServer): void {
  server.registerPrompt(
    "asteroid_week_briefing",
    {
      title: "Asteroid week briefing",
      description:
        `Fetches near-Earth-object data for a ${WINDOW_DAYS}-day window starting at the given date and ` +
        "produces a prompt asking the model to write a concise space-weather-style briefing. " +
        "The raw NEO data is included verbatim so the model can cite specific objects.",
      argsSchema: {
        start_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "start_date must be YYYY-MM-DD")
          .describe(`Start of the ${WINDOW_DAYS}-day window, YYYY-MM-DD.`),
      },
    },
    async ({ start_date }) => {
      const start = new Date(start_date + "T00:00:00Z");
      const end = new Date(start.getTime() + (WINDOW_DAYS - 1) * 86_400_000);
      const end_date = end.toISOString().slice(0, 10);

      const feed = await getNeoFeed({ start_date, end_date });

      // Build a compact table the model can scan, capped at 30 rows
      const rows: Array<{
        date: string;
        name: string;
        miss_km: number;
        velocity_kms: number;
        diameter_m_max: number;
        hazardous: boolean;
      }> = [];
      for (const [date, list] of Object.entries(feed.near_earth_objects)) {
        for (const neo of list as NearEarthObject[]) {
          const ca = neo.close_approach_data[0];
          if (!ca) continue;
          rows.push({
            date,
            name: neo.name,
            miss_km: Math.round(Number(ca.miss_distance.kilometers)),
            velocity_kms: Number(Number(ca.relative_velocity.kilometers_per_second).toFixed(2)),
            diameter_m_max: Math.round(neo.estimated_diameter.meters.estimated_diameter_max),
            hazardous: neo.is_potentially_hazardous_asteroid,
          });
        }
      }
      rows.sort((a, b) => a.miss_km - b.miss_km);
      const top = rows.slice(0, 30);

      const tableHeader = "| date | object | miss (km) | speed (km/s) | max ⌀ (m) | hazardous |";
      const tableSep = "|---|---|---|---|---|---|";
      const tableBody = top
        .map(
          (r) =>
            `| ${r.date} | ${r.name} | ${r.miss_km.toLocaleString("en-US")} | ${r.velocity_kms} | ${r.diameter_m_max} | ${r.hazardous ? "yes" : "no"} |`,
        )
        .join("\n");

      const text = [
        `Write a short space-weather briefing on near-Earth objects for the week ${start_date} → ${end_date}.`,
        "",
        `Total objects in window: ${feed.element_count}.`,
        `Hazardous count: ${rows.filter((r) => r.hazardous).length}.`,
        "",
        "Closest 30 approaches in this window:",
        "",
        tableHeader,
        tableSep,
        tableBody,
        "",
        "Format your reply as four short paragraphs:",
        "  1. Lead with the headline number and the one closest approach.",
        "  2. Highlight any hazardous-flagged objects and what 'hazardous' means here.",
        "  3. Note the largest object by upper-bound diameter.",
        "  4. Close with context: how does this week compare to a 'typical' week?",
      ].join("\n");

      return {
        description: `NEO briefing ${start_date} → ${end_date} (${feed.element_count} objects)`,
        messages: [
          {
            role: "user",
            content: { type: "text", text },
          },
        ],
      };
    },
  );
}

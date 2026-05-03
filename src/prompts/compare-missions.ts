import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { z } from "zod";
import { findMission, missions, suggestMissionNames } from "../data/missions.js";

const missionNameArg = completable(
  z.string().describe("Mission name. Autocompletes against the missions catalog."),
  async (partial) => suggestMissionNames(partial ?? ""),
);

export function register(server: McpServer): void {
  server.registerPrompt(
    "compare_missions",
    {
      title: "Compare two NASA missions",
      description:
        "Generates a prompt comparing two missions from the workshop's missions catalog (the same data " +
        "exposed via the `nasa://missions` resource). Both arguments support autocompletion — clients " +
        "that call `completion/complete` will get suggestions filtered by the partial input.",
      argsSchema: {
        mission_a: missionNameArg,
        mission_b: missionNameArg,
      },
    },
    async ({ mission_a, mission_b }) => {
      const a = findMission(mission_a);
      const b = findMission(mission_b);

      if (!a || !b) {
        const missing = !a ? mission_a : mission_b;
        const known = missions.map((m) => m.name).join(", ");
        return {
          description: `Unknown mission: ${missing}`,
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: `I asked for "${mission_a}" vs "${mission_b}", but "${missing}" isn't in the catalog. ` +
                  `Tell me which missions you can compare. Catalog: ${known}.`,
              },
            },
          ],
        };
      }

      const text = [
        `Compare these two NASA missions and write a clear, structured comparison.`,
        "",
        `**Mission A — ${a.name}**`,
        `- Status: ${a.status}`,
        `- Launch: ${a.launch_date}`,
        `- Agency: ${a.agency}`,
        `- ${a.description}`,
        "",
        `**Mission B — ${b.name}**`,
        `- Status: ${b.status}`,
        `- Launch: ${b.launch_date}`,
        `- Agency: ${b.agency}`,
        `- ${b.description}`,
        "",
        "Cover (in this order):",
        "  1. **Era and context** — what was happening in spaceflight when each launched?",
        "  2. **Primary objectives** — what were they built to do?",
        "  3. **Key achievements** — most notable contributions to science or exploration.",
        "  4. **Direct relationships** — predecessor/successor, shared instruments, parallel programs.",
        "  5. **Verdict** — what each mission's place in NASA history is.",
      ].join("\n");

      return {
        description: `Compare ${a.name} vs ${b.name}`,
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

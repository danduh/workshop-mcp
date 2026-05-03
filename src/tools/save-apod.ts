import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ListRootsResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { getApod } from "../nasa/client.js";
import { toolError } from "../util/tool-error.js";
import { instrumentTool } from "../util/langfuse.js";

export function register(server: McpServer): void {
  server.registerTool(
    "save_apod_to_disk",
    {
      title: "Save APOD to a client root directory",
      description:
        "Downloads NASA's APOD image and writes it into a directory the client has declared as a 'root'. " +
        "Demonstrates the 'roots' capability — the client tells the server which filesystem locations it's " +
        "permitted to touch. Refuses if the client has no roots, none use file://, or the resolved path " +
        "would escape the chosen root.",
      inputSchema: {
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
          .optional()
          .describe("APOD date in YYYY-MM-DD. Defaults to today."),
        filename: z
          .string()
          .regex(/^[\w.-]+\.(jpg|jpeg|png)$/i, "Filename must be a simple .jpg/.jpeg/.png with no path components")
          .optional()
          .describe("Destination filename inside the root. Defaults to 'apod-<date>.jpg'."),
      },
      annotations: {
        readOnlyHint: false, // it writes to disk
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    instrumentTool("save_apod_to_disk", async ({ date, filename }, extra) => {
      // 1) Ask the client for its roots.
      let roots: Array<{ uri: string; name?: string }>;
      try {
        const result = await extra.sendRequest(
          { method: "roots/list", params: {} },
          ListRootsResultSchema,
        );
        roots = result.roots;
      } catch (err) {
        return toolError(
          new Error(
            `Client doesn't support 'roots' — refusing to write anywhere. ` +
              `Configure roots in your MCP client (Inspector: Configuration → Roots; VSCode: workspace folders are auto-exposed). ` +
              `Original error: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }

      if (roots.length === 0) {
        return toolError(new Error("Client has no declared roots — nothing I'm allowed to write to."));
      }

      // 2) Pick the first file:// root.
      const fileRoot = roots.find((r) => r.uri.startsWith("file://"));
      if (!fileRoot) {
        return toolError(
          new Error(
            `Client provided ${roots.length} root(s) but none use the file:// scheme: ` +
              `${roots.map((r) => r.uri).join(", ")}.`,
          ),
        );
      }
      const rootPath = path.resolve(fileURLToPath(fileRoot.uri));

      // 3) Fetch the APOD.
      let apod;
      try {
        apod = await getApod({ date });
      } catch (err) {
        return toolError(err);
      }
      if (apod.media_type !== "image") {
        return toolError(
          new Error(`APOD for ${apod.date} is a video, not an image. Try a different date.`),
        );
      }

      // 4) Resolve target path; refuse if it escapes the root.
      const finalName = filename ?? `apod-${apod.date}.jpg`;
      const target = path.resolve(rootPath, finalName);
      if (target !== rootPath && !target.startsWith(rootPath + path.sep)) {
        return toolError(
          new Error(`Refusing path escape: '${finalName}' resolves outside root ${rootPath}.`),
        );
      }

      // 5) Download the image and write it.
      const imgRes = await fetch(apod.url);
      if (!imgRes.ok) {
        return toolError(new Error(`Failed to fetch image: ${imgRes.status} ${imgRes.statusText}`));
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      await fs.writeFile(target, buf);

      return {
        content: [
          {
            type: "text",
            text: [
              `Saved **${apod.title}** (${buf.length.toLocaleString("en-US")} bytes) to:`,
              `  ${target}`,
              "",
              `Root: ${fileRoot.name ?? fileRoot.uri}`,
              `Source: ${apod.url}`,
            ].join("\n"),
          },
        ],
      };
    }),
  );
}

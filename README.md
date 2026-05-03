# Step 02 — First API tool (NASA APOD)

> **You are on branch `02-first-api-tool`.** When you finish this step, run `git checkout 03-tools-deep-dive` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Have made your first **real API call from inside an MCP tool**
- Understand how to validate tool inputs with **Zod raw shapes**
- Know how to return **multiple content blocks** from a tool, including images
- Have seen the standard pattern for handling upstream API errors as tool errors

## What's new in this branch

```
src/nasa/client.ts   ← thin fetch wrapper for api.nasa.gov
src/server.ts        ← adds get_apod tool alongside ping
```

Two files changed. Same shape as step 01, just with a real tool added.

## Setup

```bash
cp .env.example .env       # if you haven't yet
# edit .env and set NASA_API_KEY=<your key from https://api.nasa.gov/>
# DEMO_KEY also works but is rate-limited (30/hour, 50/day shared globally)
```

## The NASA client (`src/nasa/client.ts`)

```ts
import "dotenv/config";

const BASE_URL = "https://api.nasa.gov";
const API_KEY: string = process.env.NASA_API_KEY ?? "DEMO_KEY";

export async function nasaFetch<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<T> {
  const url = new URL(path, BASE_URL);
  url.searchParams.set("api_key", API_KEY);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const res = await fetch(url);
  if (!res.ok) throw new NasaApiError(/* ... */);
  return (await res.json()) as T;
}
```

Three small but important choices:

| Choice | Why |
|---|---|
| **Separate file from `server.ts`** | Tools should call into a typed client, not inline `fetch`. Makes testing trivial and prevents the server file from becoming a swamp. |
| **`import "dotenv/config"`** | Side-effect import that loads `.env` once at module init. The standard pattern for ESM + dotenv. |
| **Drop `undefined` params** | Otherwise optional Zod fields become the literal string `"undefined"` in the URL. Subtle bug, easy to ship. |
| **Custom `NasaApiError`** | Lets the tool layer distinguish API errors (return as tool error) from coding bugs (let them bubble). |

## The tool (`src/server.ts`)

```ts
server.registerTool(
  "get_apod",
  {
    title: "NASA Astronomy Picture of the Day",
    description: "Fetch NASA's Astronomy Picture of the Day. Returns title, explanation, source URL, and the image. Use this when ...",
    inputSchema: {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").optional()
        .describe("APOD date in YYYY-MM-DD (UTC). Defaults to today. Earliest accepted: 1995-06-16."),
      hd: z.boolean().optional()
        .describe("Embed the high-resolution image instead of the standard one. Larger payload."),
    },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  },
  async ({ date, hd }) => { /* ... */ },
);
```

### Zod raw shapes — the SDK's gotcha

The `inputSchema` field is a **Zod raw shape** — the *object you pass to* `z.object({...})`, not the result of calling `z.object`.

```ts
// ✅ Correct
inputSchema: { date: z.string().optional() }

// ❌ Wrong — won't work
inputSchema: z.object({ date: z.string().optional() })
```

The SDK builds the JSON Schema for you from the raw shape. You get type-safe handler arguments — TypeScript infers `{ date?: string; hd?: boolean }` for the destructured args.

### `.describe()` on every field

Field descriptions show up in the JSON Schema sent to the LLM. They're how the model knows the expected format ("YYYY-MM-DD"), constraints ("earliest 1995-06-16"), and tradeoffs ("hd = larger payload"). **Skipping descriptions is the #1 cause of bad tool calls.**

### Annotations: `openWorldHint: true`

`get_apod` touches the outside world (it makes an HTTP call), so we set `openWorldHint: true`. A coding agent might use this to ask the user before running the tool, especially if the user has set `"alwaysAllow"` only for closed-world tools.

## Multiple content blocks: text + image

The tool returns a `content` array with two blocks:

```ts
{
  content: [
    { type: "text", text: "**title** — date\n\nexplanation\n\nSource: https://..." },
    { type: "image", data: "<base64>", mimeType: "image/jpeg" },
  ]
}
```

Why both? The text gives the LLM something to reason about (title, date, explanation). The image lets a vision-capable client render or analyse the picture itself.

If the APOD for the day is a **video**, we skip the image block and note it in the text. If the image fetch fails, we still return the text — best-effort embedding.

## Error handling: `isError: true`

```ts
return {
  isError: true,
  content: [{ type: "text", text: "NASA API 429: rate limit exceeded ..." }],
};
```

`isError: true` tells the client "this tool ran but failed semantically" — different from a protocol-level error (a thrown exception, which becomes a JSON-RPC error response). The LLM sees the error text as content and can decide whether to retry, ask the user for a different date, etc.

## Run and test

```bash
npm run typecheck
```

Then drive it via Inspector:

```bash
npm run inspect
```

Try:

- `get_apod` with **no arguments** → today's APOD
- `get_apod` with `date: "2024-01-01"` → New Year's Day APOD
- `get_apod` with `date: "not-a-date"` → see the **Zod validation error** come back as a JSON-RPC error
- `get_apod` with `date: "1990-01-01"` (before 1995-06-16) → see the **NASA API error** come back as `isError: true`

Or pipe raw JSON-RPC:

```bash
printf '%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_apod","arguments":{"date":"2024-01-01"}}}' \
| timeout 15 node_modules/.bin/tsx src/server.ts 2>/dev/null | tail -1 | jq -r '.result.content[0].text' | head -20
```

## Exercise

Add a **`random` mode**: a new boolean input field. When `random: true`, ignore `date` and pick a random date between 1995-06-16 and today. Hint: NASA's APOD endpoint also supports `count=1` natively — try implementing it both ways (server-side random + NASA-side `count`) and discuss tradeoffs.

## Common gotchas

- **`DEMO_KEY` is shared.** A workshop room hammering it together will hit the limit fast. Get a personal key — it's free, instant, and lifts the limit to 1000/hour.
- **APOD videos.** Some days the APOD is a YouTube video, not an image. Our code detects `media_type === "video"` and skips the image block. Test it on a known video date (e.g. 2024-04-08, the eclipse-day video).
- **Large images.** Some APODs are 5+ MB. With `hd: true` they can be 10+ MB and may exceed your client's response size limit. Ship `hd: false` (the default) unless the user explicitly asks for HD.
- **`.describe()` is not optional in practice.** A field without it is a field the LLM will misuse.

## Next

```bash
git checkout 03-tools-deep-dive
```

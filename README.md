# Step 03 — Tools deep dive

> **You are on branch `03-tools-deep-dive`.** When you finish this step, run `git checkout 04-resources` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

> **Note on the workshop plan**: `WORKSHOP.md` originally listed Mars Rover Photos as the second tool in this step. While building the workshop we discovered that endpoint (`api.nasa.gov/mars-photos/...`) is dead — the third-party Heroku app it proxied to has been retired. We swapped in NASA's Image and Video Library, which is a richer tool anyway: the same lesson, plus a real-world reminder that *upstream APIs change and your MCP server needs to adapt*.

## Learning objectives

By the end of this step you will:

- Have a **scalable file layout** for tools — one file per tool with a `register(server)` export
- Understand the right way to handle **upstream API errors** vs Zod validation errors
- Have shipped tools that demonstrate **enums, ranges, multi-image responses, and structured output**
- Know what `outputSchema` + `structuredContent` are for, and when to use them

## What's new in this branch

```
src/util/tool-error.ts              ← shared helper turning thrown errors into isError:true
src/tools/
├── index.ts                        ← registerAllTools(server)
├── ping.ts                         ← extracted from server.ts
├── apod.ts                         ← extracted from server.ts
├── image-search.ts                 ← NEW (NASA Image and Video Library)
└── near-earth-objects.ts           ← NEW (with outputSchema)
src/nasa/client.ts                  ← extended: searchImages, getNeoFeed, types
src/server.ts                       ← shrinks to ~20 lines: setup + registerAllTools
```

The server file got **smaller** as we added two tools. That's the win of this layout.

## The pattern

Every tool file looks like this:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export function register(server: McpServer): void {
  server.registerTool("name", { /* config */ }, async (args) => {
    /* handler */
  });
}
```

`tools/index.ts` imports each module and calls its `register`. Adding a new tool is two lines: a new file, and one line in `index.ts`.

This is the same pattern we'll use for resources (step 04) and prompts (step 05) — each will get its own subdirectory with the same shape.

## Tool-by-tool walkthrough

### `image-search.ts` — search + multi-image responses

```ts
inputSchema: {
  query: z.string().min(1),
  media_type: z.enum(["image", "video", "audio"]).optional(),
  year_start: z.string().regex(/^\d{4}$/).optional(),
  year_end: z.string().regex(/^\d{4}$/).optional(),
}
```

**`z.enum()`** validates against a fixed set of strings. The JSON Schema generated includes the enum values, so the LLM picks from them — it won't hallucinate "music" as a media type.

**Different base URL.** NASA's Image Library lives at `images-api.nasa.gov`, not `api.nasa.gov`, and doesn't require an API key. The client has a separate `searchImages` function so the URL/auth difference is invisible to the tool layer.

**Multiple images, capped.** Search results can have 100+ items per page. We list the top 10 in text and embed only the first 3 as image content blocks — base64 inflation makes huge responses awkward for clients to handle.

```ts
const imageFetches = await Promise.all(
  items.slice(0, MAX_EMBEDDED_IMAGES).map(async (item) => { /* fetch + base64 */ }),
);
```

`Promise.all` parallelises the image fetches. If one fails it returns null and gets filtered out — best-effort.

### `near-earth-objects.ts` — date ranges + outputSchema

```ts
const days = (endMs - startMs) / 86_400_000;
if (days > MAX_RANGE_DAYS - 1) {
  return toolError(new Error(`Date range too large ...`));
}
```

We **enforce NASA's 7-day window server-side** before making the API call. Failing fast saves a round-trip and gives a better error message than NASA's raw response.

#### `outputSchema` and `structuredContent`

This tool declares an `outputSchema` and returns `structuredContent`:

```ts
outputSchema: {
  total_count: z.number().int(),
  hazardous_count: z.number().int(),
  largest_diameter_m: z.number(),
  closest_object: z.object({...}).nullable(),
},
// ...
return {
  content: [{ type: "text", text: humanReadableSummary }],
  structuredContent: {
    total_count: feed.element_count,
    hazardous_count: hazardousCount,
    /* ... */
  },
};
```

Why both `content` and `structuredContent`?

| Field | Audience | Purpose |
|---|---|---|
| `content` | LLM (always) | Human-readable text the model reasons about |
| `structuredContent` | Programmatic clients | Machine-parseable data with a schema, useful for chaining tool calls or rendering custom UI |

Clients that don't care about structured output ignore it. Clients that do (an agent that pipes NEO output into a charting tool, say) get a typed payload with no parsing.

The SDK validates `structuredContent` against `outputSchema` before sending — schema drift fails fast.

## Error handling: three categories

| Error type | Origin | How we handle it |
|---|---|---|
| **Zod validation** | Bad arguments from the client | SDK auto-rejects — JSON-RPC error response. We don't write any code |
| **Upstream API failure** | NASA returned 4xx/5xx | `toolError(err)` → `isError: true` content. The LLM sees the message and can adapt |
| **Programmer bug** | We threw an unhandled exception | Bubbles up — the SDK turns it into a JSON-RPC error. The LLM call fails outright |

The `toolError` helper in `src/util/tool-error.ts` is the bridge: catch in the handler, return as content. It special-cases `NasaApiError` to extract the HTTP status and body snippet.

```ts
let result;
try {
  result = await searchImages(args);
} catch (err) {
  return toolError(err);
}
```

This shape repeats across all three real tools — small enough to inline, consistent enough to recognise at a glance.

## Annotations recap

Each tool sets `annotations` thoughtfully:

| Tool | `readOnlyHint` | `idempotentHint` | `openWorldHint` | Why |
|---|---|---|---|---|
| `ping` | ✅ | ✅ | ❌ | No I/O, just process state |
| `get_apod` | ✅ | ✅ | ✅ | Calls external API, no side effects |
| `search_nasa_images` | ✅ | ✅ | ✅ | Same |
| `get_near_earth_objects` | ✅ | ✅ | ✅ | Same |

A coding agent might use `openWorldHint` to ask the user before running. `readOnlyHint: false` would mean "this tool changes state" (e.g. a hypothetical `bookmark_apod` tool) — clients use it to require confirmation.

## Run and test

```bash
npm run typecheck
npm run inspect
```

Try in the Inspector:

1. **`search_nasa_images`** with `query: "hubble nebula"` — expect ~10 results with 3 embedded images.
2. **`search_nasa_images`** with `query: "apollo", year_start: "1969", year_end: "1969"` — narrow date filter.
3. **`search_nasa_images`** with `media_type: "screenshot"` — Zod rejects it (not in enum).
4. **`get_near_earth_objects`** with `start_date: "2024-01-01"`, `end_date: "2024-01-03"` — see the structured content payload alongside the text.
5. **`get_near_earth_objects`** with a 30-day range — server-side rejection before the API call.

## Exercise

1. **Cap `page_size`** server-side at 10 in `search_nasa_images` (already done in our code — try raising it and watch the response balloon).
2. **Add a `min_diameter_m` filter** to `get_near_earth_objects`. Filter the aggregation to objects above that size before computing counts.
3. **Stretch**: convert `get_apod`'s response to also return `structuredContent` with `{ date, title, source_url, copyright? }`. Define the matching `outputSchema`.

## Common gotchas

- **`outputSchema` requires `structuredContent`**. Once you declare the schema, every non-error result *must* include `structuredContent` matching it. Forgetting one half of the pair causes runtime validation errors.
- **`structuredContent` doesn't replace `content`**. Always include human-readable text in `content` — many clients and most LLMs only look there.
- **Image preview URLs.** NASA image library items expose multiple links (preview, original, captions). We pick `rel: "preview"` for embedding — usually a `~thumb` or `~small` JPEG, ideal for context windows. The original asset can be 10+ MB.
- **Two base URLs.** `api.nasa.gov` for most endpoints (key required), `images-api.nasa.gov` for the image library (no key). Don't accidentally send your `api_key` to the latter.

## Next

```bash
git checkout 04-resources
```

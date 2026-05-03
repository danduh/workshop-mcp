# Step 04 — Resources

> **You are on branch `04-resources`.** When you finish this step, run `git checkout 05-prompts` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Understand the **difference between a tool and a resource**, and when to reach for which
- Have shipped a **static resource**, a **URI template** with no listing, and a **URI template with a custom list callback**
- Know the shape of `resources/list` and `resources/read` JSON-RPC traffic

## What's new in this branch

```
src/resources/
├── index.ts                  ← registerAllResources(server)
├── missions.ts               ← STATIC: nasa://missions
├── image-by-id.ts            ← TEMPLATE: nasa://images/{nasa_id}
└── epic-by-date.ts           ← TEMPLATE: nasa://epic/{date}
src/nasa/client.ts            ← extended: getImageDetails, getEpicForDate, getEpicAvailableDates
src/server.ts                 ← also calls registerAllResources(server)
```

## Tool vs Resource — the mental model

| | **Tool** | **Resource** |
|---|---|---|
| Verb | "Do" | "Read" |
| Side effects | Maybe | Never |
| Discovery | `tools/list` (full schema) | `resources/list` (URIs + metadata) |
| Identification | Name | URI |
| Arguments | Free-form (validated by `inputSchema`) | URI template variables only |
| Equivalent in your codebase | Function call | File / database row |

When in doubt, both can carry the same data. The same APOD payload can ship as `get_apod` tool *or* as a `nasa://apod/{date}` resource — see the exercise. Picking depends on **how the LLM should think about it**: if the model should "decide to invoke this", it's a tool; if it should "consult the file", it's a resource.

Many clients also surface resources differently in the UI — VSCode, for instance, lets the user paste resources into the chat as context, separate from the tool-call mechanism.

## Resource-by-resource walkthrough

### `missions.ts` — static

```ts
server.registerResource(
  "missions",
  "nasa://missions",
  { title: "...", description: "...", mimeType: "application/json" },
  async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(...) }],
  }),
);
```

Static resources use a **plain URI string** as the second argument. `resources/list` will include them automatically — the SDK lists every static resource registered.

The body of the response is `{ contents: [...] }` where each entry has:
- `uri` — typically echo back the request URI
- `mimeType` — content type
- One of `text` or `blob` — UTF-8 string or base64 binary

The data here is hand-curated: 10 well-known NASA missions. Pure JSON, no I/O.

### `image-by-id.ts` — templated, no listing

```ts
server.registerResource(
  "image-by-id",
  new ResourceTemplate("nasa://images/{nasa_id}", { list: undefined }),
  { title: "...", description: "...", mimeType: "application/json" },
  async (uri, { nasa_id }) => { /* fetch */ },
);
```

The second argument is a **`ResourceTemplate`**. The URI pattern uses [RFC 6570](https://datatracker.ietf.org/doc/html/rfc6570) syntax — `{nasa_id}` is a variable. The handler signature gets a second arg with the parsed variables.

**`list: undefined` is deliberate**, not lazy. The Image Library has ~140k items; listing them isn't useful to a client and would explode `resources/list` responses. The SDK requires you to pass the field explicitly so you can't accidentally forget to provide a list.

> Discovery for this resource is via the `search_nasa_images` tool — once the LLM has a `nasa_id`, it constructs the URI `nasa://images/PIA07081` and reads it. Tools and resources cooperate.

The handler combines two upstream calls (`/search?nasa_id=` for metadata + `/asset/` for asset URLs) via `Promise.all` and returns one merged JSON document.

### `epic-by-date.ts` — templated WITH listing

```ts
new ResourceTemplate("nasa://epic/{date}", {
  list: async () => {
    const dates = await getEpicAvailableDates();
    const recent = dates.slice(0, 7);
    return {
      resources: recent.map(date => ({
        uri: `nasa://epic/${date}`,
        name: `EPIC ${date}`,
        description: `EPIC full-disk Earth imagery captured on ${date} (UTC).`,
        mimeType: "application/json",
      })),
    };
  },
}),
```

When listing makes sense, the `list` callback returns a **concrete set of URIs** — here, the 7 most recent dates that have EPIC imagery. A client showing a resource picker can populate it directly without calling NASA itself.

The `list` callback is *just* for discovery. Reading still goes through the `read` callback below it, which fetches the actual EPIC data for that date.

## How clients talk to resources

Two JSON-RPC methods:

```jsonc
// Discovery
{ "method": "resources/list" }
// → { "resources": [{ uri, name, description, mimeType }, ...],
//     "resourceTemplates": [{ uriTemplate, name, description, mimeType }, ...] }

// Read
{ "method": "resources/read", "params": { "uri": "nasa://missions" } }
// → { "contents": [{ uri, mimeType, text|blob }, ...] }
```

A static URI shows up in `resources` directly. A template shows up in `resourceTemplates` and the client must construct the concrete URI before calling `resources/read`.

## Run and test

```bash
npm run typecheck
npm run inspect
```

In the Inspector → **Resources** tab:

1. **`nasa://missions`** is listed under static resources. Click → see the JSON catalog.
2. **`nasa://epic/{date}`** appears under templates *and* the `list` callback's recent-7 dates appear as ready-to-pick items.
3. **`nasa://images/{nasa_id}`** appears under templates only (no `list`). Type `PIA07081` into the variable field and read it.
4. Try a **bad nasa_id** — `nasa://images/THIS_DOES_NOT_EXIST`. The handler doesn't currently catch the error — it bubbles up as a JSON-RPC error. (See exercise 2.)

Or pipe raw JSON-RPC:

```bash
printf '%s\n%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"resources/list"}' \
  '{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"nasa://missions"}}' \
| timeout 10 node_modules/.bin/tsx src/server.ts 2>/dev/null
```

## Exercise

1. **Add `nasa://apod/{date}`** as a templated resource that mirrors the `get_apod` tool. Use it from the Inspector. Discuss in the room: when would you pick the resource over the tool?
2. **Wrap resource reads in error handling.** Right now an invalid `nasa_id` throws and the client sees a JSON-RPC error. Catch the error and return a `contents: [{ ..., text: "Error: ..." }]` instead. (Resources don't have an `isError` flag — error reporting is via content.)
3. **Stretch**: add a `complete` callback for `nasa://images/{nasa_id}` that hits the search API and returns autocomplete suggestions. We'll come back to completions in step 05.

## Common gotchas

- **`list: undefined` is required, not optional**. Forgetting it is a TypeScript error — the SDK forces you to make the choice deliberately.
- **`list` returns concrete URIs, not patterns**. `resources/list` enumerates *resources*; templates are advertised separately under `resourceTemplates` in the same response.
- **Resources don't have `isError`**. Throwing produces a JSON-RPC error response. To report a "soft" failure, return a content block with the error text and a non-error mimeType. There's less convention here than in tools.
- **URI scheme is yours to invent**. We use `nasa://` because it's specific and unlikely to clash with `file://`, `http://`, etc. Pick something clearly namespaced for your domain.

## Next

```bash
git checkout 05-prompts
```

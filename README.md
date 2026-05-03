# Step 05 — Prompts (with completions)

> **You are on branch `05-prompts`.** When you finish this step, run `git checkout 06-observability` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Understand what an MCP **prompt** is — and how it differs from tools and resources
- Have shipped three prompts that together cover **simple text**, **server-side data fetching**, and **autocompletion**
- Know how the `completable()` helper makes argument fields autocomplete in clients
- Know when a prompt is the right primitive vs. a tool vs. a resource

## What's new in this branch

```
src/data/missions.ts             ← extracted from src/resources/missions.ts; now a shared source of truth
src/resources/missions.ts        ← imports from data/missions
src/prompts/
├── index.ts                     ← registerAllPrompts(server)
├── explain-apod.ts              ← fetches APOD, returns user message + image
├── asteroid-briefing.ts         ← fetches NEO data, returns formatted briefing prompt
└── compare-missions.ts          ← uses completable() for autocomplete on both args
src/server.ts                    ← also calls registerAllPrompts(server)
```

## Three primitives, three jobs

| Primitive | Initiated by | Purpose |
|---|---|---|
| **Tool** | The model | "Do something — call this function and use the result" |
| **Resource** | The user (typically) | "Here's a file/document; consider it as context" |
| **Prompt** | The user | "Run this saved-conversation template, with these arguments" |

A prompt is essentially a **server-authored conversation seed**. The user picks `compare_missions(Hubble, JWST)` from a slash-menu in their client; the server expands that into the actual messages that get sent to the model. The model never invents prompts on its own.

In VSCode/Cursor: prompts show up as slash commands or in a picker. In Claude Desktop: same idea — the user chooses a prompt by name and fills in arguments.

## Prompt-by-prompt walkthrough

### `explain_apod_for_kids` — server-side data + image embedding

```ts
async ({ date }) => {
  const apod = await getApod({ date });
  const messages = [{ role: "user", content: { type: "text", text: `I'm 10 years old. ...` } }];
  if (apod.media_type === "image") {
    // fetch + base64; push as { type: "image", data, mimeType }
  }
  return { description: `APOD for ${apod.date}`, messages };
}
```

Key idea: **the server does the fetching, the model gets the result inline**. The user picks the prompt; the server returns a `messages` array with the explanation text and (when available) the picture itself. By the time the model sees the message, all the context is already there.

This is the prompt pattern at its most useful — saving the user from a multi-step "fetch, then ask" dance.

### `asteroid_week_briefing` — a structured table in the prompt

```ts
const tableHeader = "| date | object | miss (km) | speed (km/s) | max ⌀ (m) | hazardous |";
const tableSep = "|---|---|---|---|---|---|";
const tableBody = top.map(r => `| ${r.date} | ${r.name} | ... |`).join("\n");
```

The handler aggregates the NEO feed into a Markdown table sorted by miss distance. The model gets clean, scannable data plus an instruction template specifying the four-paragraph briefing format.

This pattern shows up constantly in production prompts: **fetch raw data, transform into a model-friendly format, package with explicit formatting instructions.**

### `compare_missions` — autocompletion with `completable()`

```ts
import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { suggestMissionNames } from "../data/missions.js";

const missionNameArg = completable(
  z.string().describe("Mission name. Autocompletes against the missions catalog."),
  async (partial) => suggestMissionNames(partial ?? ""),
);

argsSchema: {
  mission_a: missionNameArg,
  mission_b: missionNameArg,
}
```

`completable(schema, completer)` wraps a Zod schema with a completion callback. When a client calls the `completion/complete` JSON-RPC method against that argument with a partial value (e.g. `"hub"`), the SDK calls our `suggestMissionNames("hub")` and ships the result back.

The result: in a UI that supports completions, typing in the `mission_a` field pops up a list filtered by what the user has typed. **No round-trip to the model** — the suggestions come straight from the server.

Single source of truth: both the `nasa://missions` resource and the `compare_missions` prompt import from `src/data/missions.ts`. Adding a mission updates both at once.

## When to choose a prompt

If the workflow is...

| Pattern | Reach for |
|---|---|
| "I want the model to look this up itself" | **Tool** |
| "Here's reference data the model should know about" | **Resource** |
| "I do this same multi-step workflow over and over" | **Prompt** |
| "The model needs both data and instructions on how to format its response" | **Prompt** |

A prompt is a *workflow*. A tool is a *function*. A resource is a *file*.

## Run and test

```bash
npm run typecheck
npm run inspect
```

In the Inspector → **Prompts** tab:

1. **`explain_apod_for_kids`** — leave `date` blank for today, or try `2024-01-01`. See the user message and (when applicable) the embedded image.
2. **`asteroid_week_briefing`** with `start_date: "2024-01-01"` — see the assembled Markdown table and instruction template.
3. **`compare_missions`** — start typing `hub` in `mission_a` and watch the autocomplete suggest "Hubble Space Telescope". Pick "Hubble Space Telescope" and "James Webb Space Telescope" and see the comparison prompt expand.
4. **`compare_missions`** with `mission_a: "made-up"` — see the graceful fallback message listing the catalog.

Or pipe raw JSON-RPC for `completion/complete`:

```bash
printf '%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"completion/complete","params":{"ref":{"type":"ref/prompt","name":"compare_missions"},"argument":{"name":"mission_a","value":"vo"}}}' \
| timeout 10 node_modules/.bin/tsx src/server.ts 2>/dev/null | tail -1 | jq '.result.completion.values'
```

## Exercise

1. **Add a `style` argument** to `explain_apod_for_kids` with completions (`enum: ["formal", "casual", "rhyming"]`) and have the prompt vary the instruction wording. Use `completable(z.string(), ...)` with a fixed list.
2. **Make `asteroid_week_briefing`'s `start_date` argument completable** — suggest the last 7 days. Use `new Date()` to compute them.
3. **Stretch**: add a `prompts/list_changed` notification path. Hint: the SDK's `RegisteredPrompt` exposes `enable()` / `disable()` — toggle one and watch the client refetch the prompt list.

## Common gotchas

- **Prompt arguments are strings**. The MCP spec restricts them to string types — Zod numbers, booleans, etc. don't translate. Validate the *content* of the string (regex, parsing) inside the handler.
- **Prompts can't return `isError`**. They produce messages. If something goes wrong, return a user message that explains the problem (see the unknown-mission fallback in `compare_missions`).
- **Completions are NOT validation**. A completer can suggest values but the user is free to type anything. Always re-validate inside the prompt handler — that's why we have `findMission` lookup.
- **The `completable()` import path**. It's `@modelcontextprotocol/sdk/server/completable.js`, not `/server` proper. The wildcard subpath `./*` in the SDK's exports map is what makes this work.

## Next

```bash
git checkout 06-observability
```

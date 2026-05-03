# Step 09 — Advanced: sampling, elicitation, roots

> **You are on branch `09-advanced`.** When you finish this step, run `git checkout 10-production` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Have used **sampling** to ask the client's LLM to do work, instead of bringing your own model
- Have used **elicitation** to interrupt a tool and ask the user a yes/no before continuing
- Have used **roots** to write to the filesystem within boundaries the client declared
- Understand why these three primitives exist — and what kind of MCP server you can build *only* with them

## What's new in this branch

```
src/tools/summarize-apod.ts        ← NEW: sampling — calls back to the client's LLM
src/tools/save-apod.ts             ← NEW: roots — writes APOD inside a client-declared dir
src/tools/neo-history.ts           ← UPDATED: elicits confirmation when num_weeks > 4
src/tools/index.ts                 ← registers both new tools
```

These three are MCP's **bidirectional** features. Up to now everything has been client-asks-server; now the server asks the client.

## The mental model

```
              client                    server
                │                         │
   ┌────────────┤   tools/call            │  ◄─ tool/resource/prompt requests (everything before now)
   │            ├────────────────────────▶│
   │            │                         │
   │            │   sampling/createMessage│  ◄─ server asks the client's LLM to generate text
   │            │◀────────────────────────┤
 server-      ┐ │   message               │
 initiated   ─┤ ├────────────────────────▶│
             ┘ │                         │
   │            │   elicitation/create    │  ◄─ server asks the user a question via the client's UI
   │            │◀────────────────────────┤
   │            │   { action, content }   │
   │            ├────────────────────────▶│
   │            │                         │
   │            │   roots/list            │  ◄─ server asks for the directories it's allowed to touch
   └────────────│◀────────────────────────┤
                │   { roots: [...] }      │
                ├────────────────────────▶│
```

## 1. Sampling — `summarize_apod`

```ts
const result = await extra.sendRequest({
  method: "sampling/createMessage",
  params: {
    messages: [{ role: "user", content: { type: "text", text: "Summarize this APOD ..." } }],
    systemPrompt: "You are a science writer. Be concise and concrete.",
    maxTokens: 200,
    temperature: 0.3,
  }
}, CreateMessageResultSchema);
```

The **server requests inference**. The **client provides** it: picks the model, optionally asks the user to approve, runs the LLM, returns the message. The server never sees an API key.

This inverts the typical direction. It's the answer to "I want to ship an MCP server that needs an LLM, but I don't want to bake in OpenAI/Anthropic credentials". Push the model choice (and the cost) to the user.

| | Without sampling | With sampling |
|---|---|---|
| API keys | Server holds them | Client holds them |
| Model choice | Server pins | User picks (in the client's settings) |
| Cost | Server pays | User pays |
| Approval | Implicit | Client can require user click-through (Inspector does) |

**Compatibility**: most modern MCP clients support sampling — Inspector, VSCode, Cursor, Claude Desktop. If a client doesn't, our tool returns a clear error.

## 2. Elicitation — `get_neo_history` confirmation

In step 06 we built `get_neo_history` with progress + cancellation. In step 08 we gated it behind `premium`. Now: ask the user before we run an expensive multi-week fetch.

```ts
if (num_weeks > 4) {
  const elicit = await extra.sendRequest({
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
  }, ElicitResultSchema);
  if (elicit.action !== "accept" || elicit.content?.confirmed !== true) {
    return toolError(new Error(`User ${elicit.action}ed the ${num_weeks}-week fetch.`));
  }
}
```

The client renders the `requestedSchema` as a form, shows the user, and returns one of `{ action: "accept" | "decline" | "cancel", content }`. Three terminal states:

| `action` | Meaning |
|---|---|
| `accept` | User filled the form and submitted; `content` has the values |
| `decline` | User explicitly said no — different from cancel |
| `cancel` | User dismissed the dialog without answering |

**Why `requestedSchema` and not just a yes/no?** Because elicitation supports rich forms: enums, multi-selects, numbers, arrays. It's the same primitive used for "the agent needs to confirm a destructive action with you" *and* "the agent needs you to fill in a missing field" — including, eventually, OAuth flows in step 10.

If the client doesn't support elicitation, `sendRequest` throws. We log and proceed unconfirmed — degrade gracefully so older clients still work.

## 3. Roots — `save_apod_to_disk`

```ts
const result = await extra.sendRequest(
  { method: "roots/list", params: {} },
  ListRootsResultSchema,
);
const fileRoot = result.roots.find(r => r.uri.startsWith("file://"));
const rootPath = path.resolve(fileURLToPath(fileRoot.uri));
const target = path.resolve(rootPath, filename);
if (!target.startsWith(rootPath + path.sep)) {
  return toolError(new Error("Refusing path escape."));
}
await fs.writeFile(target, imageBytes);
```

Roots are **the client's declaration of where the server is allowed to operate**. The server has no inherent permission to touch the filesystem — it has to ask, get a list of permitted directories, and stay within them.

Three things to do every time:

1. **Ask** — `roots/list` request
2. **Choose** — pick a `file://` root (clients may also expose `https://` workspaces, etc.)
3. **Sandbox** — resolve target path and refuse if it escapes the root (`..` traversal, symlinks, absolute paths)

Without roots a tool that wrote anywhere on disk would be a security catastrophe. Roots make the server *ask permission* before touching the filesystem — and make the boundaries explicit and inspectable.

VSCode auto-exposes its workspace folders as roots. Inspector lets you configure roots in its settings. Cursor varies by version.

## Run and test

### Sampling — Inspector

```bash
npm run inspect
```

Run `summarize_apod` with `date: "2024-01-01"`. Inspector will:

1. Show a dialog asking you to approve the sampling request
2. Forward the request to its configured LLM (you may need to set an API key in Inspector's settings)
3. Return the summary as the model's response
4. The tool result will show **"Summary via client LLM (model: <name>, stop reason: ...)"**

If you decline the approval, the tool reports the error.

### Elicitation — anywhere supporting it

Run `get_neo_history` with `num_weeks: 6` (above the threshold). The client should pop up a dialog asking "Proceed with multi-week fetch?" with a checkbox. Click cancel/decline → tool returns `User cancelled the 6-week fetch.` Click accept and confirm the checkbox → tool runs as normal.

`num_weeks: 3` doesn't trigger elicitation — it's below the threshold. Tweak the threshold in the source (`ELICIT_THRESHOLD_WEEKS`).

### Roots — Inspector

In Inspector's **Configuration** → **Roots**, add a directory (e.g. `/tmp/apod-test`). Run `save_apod_to_disk` with `date: "2024-01-01"`. Tool returns:

```
Saved **NGC 1232: A Grand Design Spiral Galaxy** (... bytes) to:
  /tmp/apod-test/apod-2024-01-01.jpg
Root: /tmp/apod-test
```

Without roots configured: tool returns `Client has no declared roots — nothing I'm allowed to write to.`

### Roots — VSCode

Open a workspace; VSCode automatically exposes the workspace folder as a root. The tool finds it without configuration.

## Exercise

1. **Multi-step elicitation.** Modify `summarize_apod` to first elicit a `style` (enum of "formal" / "casual" / "rhyming") before sampling. Use the elicited value in the systemPrompt.
2. **Roots picker.** When more than one root is provided, instead of picking the first `file://`, elicit the user's choice as an enum. Pure roots → elicitation chain demo.
3. **Stretch — sampling with image input.** Some clients support image content blocks in sampling messages. Pass the APOD image base64 alongside the text and ask "describe what you see in this image."
4. **Stretch — model preferences.** Sampling supports `modelPreferences` to hint the desired model. Add `modelPreferences: { hints: [{ name: "claude-3-5-sonnet" }], intelligencePriority: 0.8 }` and observe how the client honours it.

## Common gotchas

- **Sampling needs client capability.** A client that doesn't advertise sampling at initialize time can't be asked. Our error handling catches this and reports it cleanly — clients vary in support.
- **Elicitation isn't validation.** A user can `decline` a request that the schema says is required. Always handle the three actions explicitly. `default: false` on a boolean doesn't mean the user has to flip it true.
- **Roots can be relative URIs.** Some clients pass things like `file:///workspace/proj`. Always `fileURLToPath` + `path.resolve` to canonicalise before comparing.
- **Path escape is real.** Even with the client's permission, sanitise filenames (no path separators, no `..`). The check `target.startsWith(rootPath + path.sep)` is the canonical pattern; don't reinvent it with regex.
- **Network calls inside elicitation timeouts.** Some clients time out elicitation if the user doesn't respond fast. Don't block other I/O while you wait. Our handler does the elicit *before* fetching, which is the correct order.

## Next

```bash
git checkout 10-production
```

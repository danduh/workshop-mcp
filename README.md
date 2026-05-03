# Step 01 — Hello World (stdio)

> **You are on branch `01-hello-world`.** When you finish this step, run `git checkout 02-first-api-tool` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Have a working MCP server running over **stdio**
- Understand the three things every server needs: an `McpServer`, at least one capability registered, and a connected `Transport`
- Know how to **inspect** the server with the official MCP Inspector
- Know how to **wire it into VSCode** (and Cursor) via `.vscode/mcp.json`

## What's new in this branch

```
src/server.ts             ← real MCP server replaces the step 00 stub
.vscode/mcp.example.json  ← VSCode/Cursor MCP config template
.gitignore                ← .vscode/mcp.json is now personal (ignored)
```

The diff from `00-starter` is essentially **one file** — `src/server.ts`. That's the headline: a working MCP server is around 30 lines of TypeScript.

## The code, walked through

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({
  name: "workshop-mcp",
  version: "0.1.0",
});
```

`McpServer` is the **high-level** SDK class. It wraps a lower-level `Server` and gives you ergonomic `registerTool` / `registerResource` / `registerPrompt` methods. Use the high-level class unless you have a specific reason not to.

```ts
server.registerTool(
  "ping",
  {
    title: "Ping",
    description: "Health-check tool ...",
    inputSchema: {},
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  },
  async () => ({
    content: [{ type: "text", text: `pong @ ${new Date().toISOString()} ...` }],
  }),
);
```

A tool registration has four parts:

| Part | Purpose |
|---|---|
| **name** (`"ping"`) | the identifier the LLM sees |
| **title** (`"Ping"`) | optional human label, shown in Inspector / clients |
| **description** | tells the LLM what the tool is for and when to use it. **This is the most important field** — bad descriptions = bad tool calls |
| **inputSchema** | a Zod *raw shape* (the object you'd pass to `z.object({...})`). Empty `{}` = no arguments |
| **annotations** | hints to the client. `readOnlyHint` (no side effects), `idempotentHint` (safe to retry), `openWorldHint` (touches the outside world). Clients use these for UX |

The handler returns `{ content: [...] }` — a list of content blocks. Text is the simplest; we'll see image, resource, and embedded-resource content blocks in later steps.

```ts
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[workshop-mcp] connected via stdio");
}
```

`StdioServerTransport` reads JSON-RPC requests from **stdin** and writes responses to **stdout**, one message per line. That's why **all logging must go to stderr** — anything on stdout gets parsed as a protocol message and breaks the client.

## Run and test

### Option A — MCP Inspector (recommended for development)

The Inspector is a browser UI that speaks MCP. It lets you list tools, call them with custom args, see raw JSON-RPC, and watch notifications.

```bash
npm run inspect
```

This runs `npx -y @modelcontextprotocol/inspector tsx src/server.ts`. It will:

1. Start a small web server (logs the URL to your terminal)
2. Spawn `tsx src/server.ts` as a child process and pipe JSON-RPC over stdio to it
3. Open the UI in your browser

In the UI:

- Click **Connect** (it should auto-connect)
- Open the **Tools** tab → you'll see `ping`
- Click **Run Tool** → see the `pong @ ...` response

### Option B — VSCode / Cursor

```bash
cp .vscode/mcp.example.json .vscode/mcp.json
```

Then:

- **VSCode 1.99+**: open the Chat view (sidebar). The `workshop-mcp` server should connect automatically. Type `#ping` or ask the assistant to "run the ping tool" and watch it call your code.
- **Cursor**: same `mcp.json` shape works. Cursor reads `.cursor/mcp.json` by default — you may want to symlink or copy. Settings → MCP → reload servers.

### Option C — Raw JSON-RPC pipe (the underlying truth)

You can drive the server by hand. This is what the Inspector and IDEs do under the hood:

```bash
printf '%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"ping","arguments":{}}}' \
| npm run dev --silent
```

You'll see the `initialize` response, then the `pong @ ...` content come back as a `tools/call` result. This is worth doing **once** — it demystifies the protocol.

## Key choices in this step

| Choice | Reason |
|---|---|
| **`McpServer` (high-level)** | Less ceremony than the raw `Server` class — most code uses this |
| **`stdio` transport** | Simplest possible deployment: client spawns server as a child process. No ports, no auth, no networking |
| **Empty `inputSchema: {}`** | `ping` takes no args. Strictly enforced — passing `arguments: {foo: 1}` returns a validation error |
| **`annotations`** | Pure metadata for the client. Doesn't change behaviour, but a thoughtful client (like a coding agent) uses these to decide whether to ask the user before running |

## Exercise

1. **Add a `time` argument** to `ping`: an optional ISO timestamp. If present, return how far in the past/future it is. Use `inputSchema: { time: z.string().datetime().optional() }` (you'll need `import { z } from "zod"`).
2. **Try a bad call**: send `{"name":"ping","arguments":{"time":"not-a-date"}}` from Inspector. Note the validation error format — you don't write that error handling yourself.

## Common gotchas

- **`console.log` corrupts stdio.** Use `console.error` exclusively in server code. Step 06 introduces proper logging via the protocol's `notifications/message`.
- **VSCode caches the server**. After editing `src/server.ts`, restart the server from the Chat view's MCP menu — VSCode doesn't auto-restart on file change.
- **Inspector spawns a fresh process every time you click Connect**. So `tsx`-style hot reload doesn't help; just reconnect.

## Next

```bash
git checkout 02-first-api-tool
```

# Step 07 — HTTP transport (Streamable HTTP)

> **You are on branch `07-http-transport`.** When you finish this step, run `git checkout 08-auth` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Have **the same MCP server running on two transports** — stdio and Streamable HTTP — with no duplication of tool/resource/prompt code
- Understand the **session lifecycle** (`Mcp-Session-Id`, initialize, GET for SSE, DELETE for termination)
- Know the difference between **stateful and stateless** modes and when to pick each
- Have driven the HTTP server with `curl` and seen the raw protocol traffic

## What's new in this branch

```
src/server-shared.ts        ← createServer() factory + attachShutdownHandlers()
src/server.ts               ← stdio entry, slimmed to use createServer()
src/server-http.ts          ← NEW: Express + StreamableHTTPServerTransport
.vscode/mcp.example.json    ← second entry for the HTTP transport
package.json                ← + express, + @types/express, + dev:http / start:http scripts
```

The tool/resource/prompt code in `src/tools/`, `src/resources/`, `src/prompts/` is **untouched**. That's the point: transport is one concern, protocol surface is another.

## stdio vs HTTP — when to use which

| | **stdio** | **Streamable HTTP** |
|---|---|---|
| Spawn model | Client launches server as child process | Server runs independently, client connects over network |
| Sessions | One-to-one | One-to-many (many clients per server) |
| Auth | Implicit (whoever spawned the process) | Explicit — bearer tokens, OAuth, etc. (step 08) |
| Networking | None | Need a port, possibly TLS, possibly a reverse proxy |
| Ideal for | Local dev tools, IDE integrations | Hosted servers, multi-user agents, remote MCP |
| Hot-reload | Restart client | Just restart the server |

**Streamable HTTP** is the spec's name for the modern HTTP transport (introduced in MCP 2025-03-26, replacing the old SSE-based transport). Single endpoint, three HTTP verbs.

## The session lifecycle

```
client                                   server
  │                                        │
  │  POST /mcp  {method:"initialize"}      │
  ├───────────────────────────────────────▶│
  │                                        │   sessionIdGenerator() → "abc-123"
  │      200 OK                            │   onsessioninitialized("abc-123")
  │      Mcp-Session-Id: abc-123           │   transports["abc-123"] = transport
  │      {result: {...}}                   │
  │◀───────────────────────────────────────┤
  │                                        │
  │  POST /mcp  {method:"tools/call",…}    │
  │  Mcp-Session-Id: abc-123               │
  ├───────────────────────────────────────▶│
  │      200 OK / SSE chunked              │
  │◀───────────────────────────────────────┤
  │                                        │
  │  GET /mcp  (open notifications stream) │
  │  Mcp-Session-Id: abc-123               │
  ├───────────────────────────────────────▶│
  │      200 OK / Content-Type: text/event-stream
  │◀━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━│  (long-lived; server pushes notifications)
  │                                        │
  │  DELETE /mcp                           │
  │  Mcp-Session-Id: abc-123               │
  ├───────────────────────────────────────▶│   onsessionclosed("abc-123")
  │      204 No Content                    │   transports.delete("abc-123")
  │◀───────────────────────────────────────┤
```

Three verbs at one endpoint:

| | Role |
|---|---|
| `POST /mcp` | JSON-RPC requests + notifications (client → server) |
| `GET /mcp` | Open the server-initiated SSE stream (notifications/progress flow back here) |
| `DELETE /mcp` | Explicit session termination |

## Stateful vs stateless

```ts
// Stateful — what we use here
new StreamableHTTPServerTransport({
  sessionIdGenerator: () => randomUUID(),
})

// Stateless — every request is independent, no session id
new StreamableHTTPServerTransport({
  sessionIdGenerator: undefined,
})
```

| | **Stateful** | **Stateless** |
|---|---|---|
| Sessions | Yes — server tracks each client | No — every request is fresh |
| Notifications / progress | ✅ via SSE | ❌ no persistent connection |
| Cancellation | ✅ | Limited |
| Per-request memory | One `McpServer` per session | Could share or recreate per request |
| Horizontal scaling | Sticky sessions or shared store needed | Trivial — any pod handles any request |
| Verdict | Default for full-featured MCP | When you need to scale a read-only tool surface across many pods |

We use **stateful** because step 06's progress notifications and cancellation only work over a persistent stream.

## The transport-per-session pattern

```ts
const transports = new Map<string, StreamableHTTPServerTransport>();

app.post("/mcp", async (req, res) => {
  const sessionId = req.header("mcp-session-id");
  let transport: StreamableHTTPServerTransport;

  if (sessionId && transports.has(sessionId)) {
    transport = transports.get(sessionId)!;       // existing session
  } else if (!sessionId && isInitialize(req.body)) {
    // new session — create transport, give it an McpServer
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => transports.set(id, transport),
      onsessionclosed: (id) => transports.delete(id),
    });
    const server = createServer();
    await server.connect(transport);
  } else {
    res.status(400).json({ error: "..." });
    return;
  }

  await transport.handleRequest(req, res, req.body);
});
```

Two things to notice:

1. **One `McpServer` per session.** Each session gets its own server instance — that's how per-client state (e.g. step 08's auth context) gets scoped properly.
2. **The 400 branch is critical.** Non-initialize requests without a session id, or with a stale session id, must be rejected — otherwise a misbehaving client could leak state from another session.

## Run and test

### Start the HTTP server

```bash
npm run dev:http
# → [workshop-mcp] HTTP listening on http://localhost:3300/mcp
```

### Drive it with `curl` (the underlying truth)

```bash
# 1. Initialize — capture the session id
SESSION=$(curl -sS -i -X POST http://localhost:3300/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}' \
  | tee /dev/stderr | grep -i "^mcp-session-id:" | sed 's/.*: //;s/\r//')
echo "session: $SESSION"

# 2. Send the initialized notification
curl -sS -X POST http://localhost:3300/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'

# 3. Call ping
curl -sS -X POST http://localhost:3300/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: $SESSION" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"ping","arguments":{}}}'

# 4. Terminate
curl -sS -X DELETE http://localhost:3300/mcp -H "Mcp-Session-Id: $SESSION"
```

### Inspector

```bash
npm run inspect:http
```

Inspector launches → in the UI pick **Streamable HTTP** as transport, set URL to `http://localhost:3300/mcp`, click **Connect**. From here it behaves identically to the stdio Inspector — every tool/resource/prompt is the same.

### VSCode

`.vscode/mcp.example.json` now has two entries — `workshop-mcp-stdio` and `workshop-mcp-http`. After `cp .vscode/mcp.example.json .vscode/mcp.json`, the HTTP server appears in VSCode's chat MCP picker. (Run `npm run dev:http` first.)

### Two clients, one server

The HTTP version is multi-tenant. Open Inspector AND VSCode against the same server simultaneously — they get distinct session ids, distinct `McpServer` instances, but share the underlying tool definitions and the same Langfuse project. Distinct sessions show up as separate traces.

## Langfuse on HTTP

Same instrumentation as step 06 — every tool call becomes a Langfuse trace, every NASA fetch becomes a child span. The `AsyncLocalStorage`-based context propagation works identically because we attached the trace at the *handler* level, not the transport level.

One small win: HTTP gives the SIGTERM handler more time to flush. Stdio servers can be SIGKILL'd by impatient clients; an HTTP server you control runs until it gets a clean signal.

## Exercise

1. **Add a `/health` endpoint** that returns `{status:"ok", sessions: <count>}` — useful for load balancer probes. Use the `transports.size`.
2. **Add CORS** so a browser-based client can connect: `app.use(cors({ origin: "..." }))`. (Stateful HTTP MCP from a browser is rare but possible.)
3. **Switch one route to stateless mode** — `/mcp/stateless`, `sessionIdGenerator: undefined`. Drive it with curl (no session header). Confirm progress notifications no longer come back.
4. **Stretch**: try running two HTTP servers behind a sticky-session load balancer (e.g. nginx with `ip_hash`). Confirm sessions stay pinned.

## CORS — why it's enabled

We mount `cors()` so the **MCP Inspector can connect in "direct" mode** (no proxy) from your browser. Three things had to happen:

```ts
app.use(cors({
  origin: true,                                              // echo the request origin
  exposedHeaders: ["Mcp-Session-Id"],                        // let JS read the session id
  allowedHeaders: ["Content-Type", "Mcp-Session-Id", "Authorization", "Accept"],
}));
```

| Without this... | What breaks |
|---|---|
| no `cors()` middleware | Inspector's `OPTIONS /mcp` preflight fails — "direct" mode can't connect at all |
| no `exposedHeaders: ["Mcp-Session-Id"]` | preflight passes, but the browser hides the session id from the Inspector → every request looks "uninitialized" |
| no `Authorization` in `allowedHeaders` | bearer tokens (step 08) get stripped by the browser before they reach the server |

> **Production note**: `origin: true` is permissive — it echoes whatever origin sent the request. In production, lock it to specific origins (`origin: ["https://my-ide.example.com"]`) or use an allow-list function.

## Common gotchas

- **`Accept: application/json, text/event-stream`**. The transport requires both content types in the Accept header. Forget it and you get a 406. Inspector and IDE clients set this automatically.
- **Body parsing**. The transport needs `req.body` already parsed. `app.use(express.json())` handles that for POST.
- **GET 405 / 404**. Hitting GET without an active session returns 400. GET is for the SSE stream, not for browsing.
- **Multiple `McpServer` instances**. In stateful mode you get one per session — for thousands of concurrent users that's a lot of objects. Production servers typically share state via external stores (Redis, etc.) and recreate the McpServer wrapper as needed.
- **DNS rebinding protection**. Production servers should set `allowedHosts` in the transport options to prevent local-network attacks. We skip it here for clarity.
- **CORS without exposed headers is silently broken**. The `Mcp-Session-Id` header issue is the most common Inspector "I'm connected but nothing works" symptom. Always include it.

## Next

```bash
git checkout 08-auth
```

# Step 08 — Bearer-token auth + tool gating

> **You are on branch `08-auth`.** When you finish this step, run `git checkout 09-advanced` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Have **HTTP-only bearer-token auth** wired through Express middleware
- Understand how `req.auth` flows into tool handlers as `extra.authInfo`
- Know how to **gate tools by tier** with a single helper, without touching the registration code
- Have a `whoami` tool that proves identity propagation works
- See **Langfuse traces tagged with the authenticated user**

## Why bearer (and not OAuth)?

The MCP spec ships an OAuth 2.1 profile for HTTP transport — the right choice when you're publishing an MCP server to anonymous users. But in production we usually need something more pragmatic:

> **The bearer token represents user identity in a system you already trust.** Your front-end has already authenticated the user; all you need is to forward that identity to the MCP server, and from there potentially out to upstream APIs.

This is the pattern in this step: token in `Authorization: Bearer ...`, validated against an allowlist (would be a JWT verifier or a database lookup in production), and the resolved identity flows downstream as `AuthInfo`. OAuth's full handshake is overkill for this.

## What's new in this branch

```
src/auth/
├── tokens.ts              ← parse WORKSHOP_TOKENS env, lookup function
├── middleware.ts          ← Express bearer middleware → req.auth (SDK AuthInfo shape)
└── require-tier.ts        ← tool-side helper for tier checks
src/tools/whoami.ts        ← NEW — reports the active identity
src/tools/near-earth-objects.ts ← gated: requires premium
src/tools/neo-history.ts   ← gated: requires premium
src/server-http.ts         ← bearerAuth mounted on /mcp routes
.env.example               ← WORKSHOP_TOKENS with sample tokens
```

`src/server.ts` (stdio) is **unchanged** — stdio stays unauthenticated by design.

## Setup

Add tokens to your `.env`:

```bash
WORKSHOP_TOKENS=workshop-basic:alice:basic,workshop-premium:bob:premium
```

Format is `token:user:tier`, comma-separated. Tier is `basic` or `premium`. The token is the secret value the client sends in `Authorization: Bearer …`; the user and tier are what the server resolves it to.

If `WORKSHOP_TOKENS` is empty, the server still starts but every HTTP request returns 401.

## How auth flows end-to-end

```
client                 Express                 SDK transport            tool handler
  │                       │                         │                        │
  │ POST /mcp             │                         │                        │
  │ Authorization: Bearer │                         │                        │
  │ workshop-premium      │                         │                        │
  ├──────────────────────▶│                         │                        │
  │                       │ bearerAuth():           │                        │
  │                       │   parse header          │                        │
  │                       │   lookupToken()         │                        │
  │                       │   req.auth = AuthInfo{} │                        │
  │                       ├────────────────────────▶│                        │
  │                       │                         │ handleRequest(req,…)   │
  │                       │                         │ reads req.auth         │
  │                       │                         ├───────────────────────▶│
  │                       │                         │                        │ extra.authInfo
  │                       │                         │                        │ requireTier(…)
```

The SDK's `StreamableHTTPServerTransport` natively reads `req.auth` and propagates it as `extra.authInfo` in every handler. We don't need an `AsyncLocalStorage` here — the SDK's already done the plumbing.

## The middleware (`src/auth/middleware.ts`)

```ts
export function bearerAuth(req: Request, res: Response, next: NextFunction): void {
  const match = (req.header("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) { res.status(401).set("WWW-Authenticate", "...").json({...}); return; }

  const info = lookupToken(match[1]!);
  if (!info) { res.status(401).set("WWW-Authenticate", "...invalid_token").json({...}); return; }

  (req as Request & { auth?: AuthInfo }).auth = {
    token: info.token,
    clientId: info.user,
    scopes: [`tier:${info.tier}`],
    extra: { tier: info.tier },
  };
  next();
}
```

Three details worth highlighting:

| Detail | Why |
|---|---|
| **`WWW-Authenticate` on 401** | RFC 6750 says auth-failure responses must include this header. Some clients refuse to retry without it. |
| **JSON-RPC error body, not plain text** | Even on a 401, MCP clients expect a JSON-RPC envelope. We give them one. |
| **`scopes` and `extra.tier`** | We render the tier as both a scope string (`tier:premium` — the spec's primary signal) and a typed `extra` field. Handlers can read whichever shape they prefer. |

## The tier helper (`src/auth/require-tier.ts`)

```ts
export function requireTier(authInfo, required) {
  const have = getTier(authInfo);
  if (have === "unauthenticated") return { ok: true };  // stdio = trusted local
  if (required === "basic") return { ok: true };
  if (have === "premium") return { ok: true };
  return { ok: false, reason: `requires 'premium'; you have '${have}'.` };
}
```

The "unauthenticated → trusted" branch is deliberate. **stdio runs as the local user** — whoever launched the process is, by definition, allowed everything. The HTTP path always has `authInfo` set (the middleware rejects unauth requests before the SDK even sees them), so this branch only fires for stdio.

## Tools using it

```ts
// src/tools/get_neo_history.ts
instrumentTool("get_neo_history", async ({ start_date, num_weeks }, extra) => {
  const tier = requireTier(extra?.authInfo, "premium");
  if (!tier.ok) return toolError(new Error(tier.reason));
  // … normal logic
})
```

Same shape in `near-earth-objects.ts`. **The gate is one line at the top of the handler.** No registration-time complexity, no separate "premium tools" registry — just a check that runs per call.

> **Stretch alternative**: filter tools at registration time so basic users never see premium tools in `tools/list`. The SDK exposes `RegisteredTool.disable()` — see exercise 3.

## The `whoami` tool

```ts
async (_args, extra) => {
  const auth = extra?.authInfo;
  if (!auth) return { content: [{ type: "text", text: "unauthenticated — stdio, trusted local." }] };
  return { content: [{ type: "text", text: `Authenticated as ${auth.clientId}\nTier: ${auth.extra?.tier}` }] };
}
```

Useful for confirming the auth pipeline works without making any upstream calls. Run it from any client and you immediately know what identity the server resolved.

## Run and test

### 1. Stdio (no auth — unchanged)

```bash
npm run inspect
# whoami → "unauthenticated — stdio, trusted local."
# get_neo_history works with no token
```

### 2. HTTP — basic tier

```bash
WORKSHOP_TOKENS=workshop-basic:alice:basic,workshop-premium:bob:premium \
  npm run dev:http
```

In another terminal:

```bash
SESSION=$(curl -sS -i -X POST http://localhost:3300/mcp \
  -H "Authorization: Bearer workshop-basic" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1"}}}' \
  | tr -d '\r' | grep -i '^mcp-session-id:' | awk '{print $2}')

# whoami → "Authenticated as alice / Tier: basic"
curl -sS -X POST http://localhost:3300/mcp \
  -H "Authorization: Bearer workshop-basic" \
  -H "Mcp-Session-Id: $SESSION" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"whoami","arguments":{}}}'

# get_neo_history → tool error: "requires 'premium'; you have 'basic'."
```

### 3. HTTP — premium tier

Same as above with `Authorization: Bearer workshop-premium`. `whoami` reports `Tier: premium`, and `get_neo_history` runs.

### 4. HTTP — no token

```bash
curl -sS -i -X POST http://localhost:3300/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
# → 401 Unauthorized
# → WWW-Authenticate: Bearer realm="workshop-mcp"
```

### Inspector

In the Inspector → **Configuration**: under "Authentication" set `Authorization: Bearer workshop-premium` (or basic). Reconnect. The tool list and `whoami` will reflect the chosen tier.

## Langfuse traces with identity

`whoami` and the other tools all run inside `instrumentTool`, which captures `extra.authInfo`. After running tools as Alice and Bob, refresh Langfuse — traces include the user as part of the trace input metadata. You can filter by user in the dashboard.

## Exercise

1. **Add a `read-only` scope.** Some users should be able to read APOD but not search the image library. Implement with a new tier or with explicit scopes (e.g., `nasa:read`, `nasa:search`). Update `requireTier` accordingly.
2. **Make 401 responses Langfuse-traceable.** Right now auth failures never reach a tool, so they don't appear in traces. Add a Langfuse `event` from the middleware so denied requests show up.
3. **Capability filtering at `tools/list`.** Wire the auth context into `createServer(authInfo)` so basic users never see premium tools advertised. Hint: keep references to the `RegisteredTool` returned by `registerTool()` and call `.disable()` based on auth at session init.
4. **Stretch — token introspection.** Replace the static allowlist with a JWT verifier (`jose` or `jsonwebtoken`). Tier becomes a JWT claim. The middleware shape doesn't change — only `lookupToken` does.

## Common gotchas

- **CORS allowlist must include `Authorization`.** Step 07 already added this. Without it, browsers strip the header on cross-origin requests and every call comes through as 401.
- **stdio + auth = mismatch.** Don't add bearer middleware to stdio. Stdio has no HTTP layer to put a header on, and the local user is implicitly trusted.
- **Tokens in URLs** are a leak vector — they end up in proxy logs, browser history, referers. Always pass via `Authorization` header.
- **Don't log the token.** Our Langfuse instrumentation captures `extra.authInfo` which includes `token`. In production, redact it the same way we redacted `api_key` from URLs in step 06.
- **Token rotation**. Real-world tokens expire. Wire `expiresAt` into AuthInfo, check it in middleware, return 401 with `error="token_expired"` so clients can refresh.

## Next

```bash
git checkout 09-advanced
```

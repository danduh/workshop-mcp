# Step 10 — Production patterns

> **You are on branch `10-production`. This is the last step.**
> Master plan: [WORKSHOP.md](./WORKSHOP.md). Demo notes (gitignored): `.hidden/demos.md`.

## Learning objectives

By the end of this step you will:

- Have a **TTL cache** in front of every NASA call, with hit/miss visible in Langfuse
- Have a **token-bucket rate limiter** keyed by bearer (or by `stdio:local` for local sessions)
- See **capability filtering** at session init — basic clients get a different `tools/list` than premium
- Know how to **containerise** the server, where the gotchas are on serverless, and what's left for production

## What's new in this branch

```
src/util/cache.ts                  ← TTL memoizer; emits cache:hit / cache:miss Langfuse events
src/util/rate-limit.ts             ← token bucket per (bearer|stdio); per-tier capacity
src/util/langfuse.ts               ← instrumentTool now also rate-limits (rejects with isError)
src/auth/tool-gating.ts            ← applyTierGating(server, authInfo) — disable() premium tools for basic
src/server-shared.ts               ← createServer(authInfo?) threads identity into gating
src/server-http.ts                 ← /health endpoint; passes req.auth into createServer
src/nasa/client.ts                 ← every fetch is wrapped in memoize() with a 5-minute TTL
Dockerfile                         ← multi-stage build, non-root user, HEALTHCHECK
.dockerignore                      ← keep build context lean
```

## 1. Caching — `src/util/cache.ts`

```ts
export async function memoize<T>(key, ttlMs, producer): Promise<T> {
  const hit = get<T>(key);
  if (hit !== undefined) {
    currentParent()?.event({ name: "cache:hit", input: { key, ttlMs } });
    return hit;
  }
  currentParent()?.event({ name: "cache:miss", input: { key, ttlMs } });
  const value = await producer();
  put(key, value, ttlMs);
  return value;
}
```

`fetchJson()` now wraps every NASA call:

```ts
const cacheKey = `${label}:${redact(url)}`;
return memoize(cacheKey, CACHE_TTL_MS, () => doFetch(url, label, options));
```

Two effects:

| | Without cache | With cache |
|---|---|---|
| First call to `get_apod 2024-01-01` | Hits api.nasa.gov | Hits api.nasa.gov |
| Repeat call within 5 min | Hits api.nasa.gov | Returns instantly |
| Langfuse trace | one `fetch:NASA API` span | one `cache:hit` event, no span |

The cache key drops `api_key` (single-tenant on this server) but keeps every other query param so each `(date, hd)` combo gets its own slot.

**This is in-process only.** With multiple pods, each has its own copy and hit ratio drops. Production: swap for Redis or a shared cache.

## 2. Rate limiting — `src/util/rate-limit.ts`

Token-bucket per identity:

| Tier | Capacity (burst) | Steady rate |
|---|---|---|
| `premium` | 60 | 60 / minute |
| `basic` | 10 | 10 / minute |
| `unauthenticated` (stdio) | 100 | 100 / minute |

Stdio's "100/min" is for the trusted local user — not really protecting the server, just preventing a runaway loop.

```ts
export function checkRateLimit(authInfo): { ok: true } | { ok: false; reason: string } {
  const tier = getTier(authInfo);
  const limit = LIMITS[tier];
  const key = authInfo ? `bearer:${authInfo.token}` : "stdio:local";
  const result = consume(key, limit);
  return result.ok ? { ok: true } : { ok: false, reason: `Rate limit exceeded (${limit.label})...` };
}
```

`instrumentTool` now wraps every tool with this check **before** opening the Langfuse trace. Denied calls become a cheap `rate-limit:denied` event on the parent (or stderr if no parent), not a full trace — keeps the dashboard clean when bots hammer you.

## 3. Capability filtering — `src/auth/tool-gating.ts`

Basic clients shouldn't even *see* premium tools in `tools/list`. We do this at session init by reaching into the SDK's internal registry and calling `disable()`:

```ts
const PREMIUM_TOOLS = new Set(["get_near_earth_objects", "get_neo_history"]);

export function applyTierGating(server: McpServer, authInfo?: AuthInfo): void {
  const tier = getTier(authInfo);
  if (tier === "premium" || tier === "unauthenticated") return;

  const registry = (server as any)._registeredTools;
  for (const name of PREMIUM_TOOLS) {
    registry?.[name]?.disable?.();
  }
}
```

`createServer(authInfo?)` calls this after `registerAll*()`. The HTTP entry passes `req.auth`; stdio passes `undefined` (full toolset).

> **Defence in depth.** The in-handler `requireTier(...)` check from step 08 stays. Capability filtering hides the tool; the runtime check rejects the call if a malicious client tried to invoke it anyway. Belt and suspenders.

> **Heads-up on private API.** `_registeredTools` is an SDK internal — a future SDK version could rename it. If basic clients suddenly see premium tools again, that's the field to check.

## 4. `/health` endpoint

```ts
app.get("/health", (_req, res) => {
  res.json({ status: "ok", sessions: transports.size, uptime_s: Math.round(process.uptime()) });
});
```

No auth, no DB, no upstream calls — just confirms the process is up and counts open sessions. Container orchestrators (Docker, Kubernetes, Fly.io, Cloud Run) poll this.

## 5. Containerisation — `Dockerfile`

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3300
EXPOSE 3300
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/dist ./dist
USER node
HEALTHCHECK CMD wget -qO- http://localhost:${PORT}/health || exit 1
CMD ["node", "dist/server-http.js"]
```

Multi-stage so the final image has no source, no TypeScript compiler, no dev deps. Runs as `node` user (UID 1000), not root. Image size: ~200 MB (Alpine + Node + production deps).

Build and run:

```bash
docker build -t workshop-mcp .
docker run --rm -p 3300:3300 --env-file .env workshop-mcp
```

## Deployment shapes

| Target | What changes | What's tricky |
|---|---|---|
| **Container (Docker, Kubernetes, Fly.io, Cloud Run)** | Use the Dockerfile as-is | Stateful sessions need sticky routing — load balancer must keep a client's requests on one pod. Kubernetes: session affinity via `service.spec.sessionAffinity: ClientIP` or use cookies. Or run stateless (sessionIdGenerator: undefined) and lose progress notifications. |
| **Cloudflare Workers / Bun / Deno** | Swap `StreamableHTTPServerTransport` for `WebStandardStreamableHTTPServerTransport` (the SDK provides both). Drop Express, use the platform's native `Request`/`Response`. | No long-lived in-process state — Workers can be evicted between requests. Move sessions to Durable Objects. |
| **Vercel / AWS Lambda** | One McpServer per invocation. Stateless mode only (sessionIdGenerator: undefined). | Cold starts on the first request. SSE / streaming has spotty support; a pure JSON-response transport is safer. |
| **Long-running VM** | Just `node dist/server-http.js` behind a reverse proxy (nginx, Caddy) for TLS. | Easiest path; no exotic constraints. |

## Production checklist

Before shipping outside the workshop, walk through these:

- [ ] **CORS origin** restricted (`origin: ["https://your-ide.example"]`, not `true`)
- [ ] **DNS rebinding protection** — set `allowedHosts` on the StreamableHTTPServerTransport options
- [ ] **TLS** at the reverse proxy or LB; `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`
- [ ] **Token storage** moved off the env-var allowlist to a real source (KMS-encrypted DB, secrets manager, JWT verification)
- [ ] **Token rotation + expiry** — wire `expiresAt` into AuthInfo, return 401 with `error="token_expired"`
- [ ] **Rate-limit store** moved to Redis if you have multiple pods
- [ ] **Cache backend** moved to Redis or Memcached
- [ ] **Logs scrubbed** — never log full request bodies; redact `api_key`, `Authorization`, NASA responses with PII (you don't have any here, but the pattern matters)
- [ ] **Langfuse retention + access** — who can see traces? Workshop traces include user inputs
- [ ] **Graceful shutdown timeout** — give Langfuse + active sessions time to drain on SIGTERM. Default `process.exit(0)` after `await shutdown()` is OK; if you have other resources, drain them too
- [ ] **Health and readiness split** — `/health` is liveness ("am I a process?"); a separate `/ready` checks upstream NASA reachability before accepting traffic
- [ ] **Metrics** — add a `/metrics` endpoint or push to Prometheus / OpenTelemetry alongside Langfuse
- [ ] **Auth on the inspector port** if you expose it remotely — Inspector's "direct" mode bypasses no auth, but proxy mode is wide open

## Run and test

```bash
npm run typecheck

# Stdio (no rate limit visible — generous limits, no auth)
npm run inspect

# HTTP with rate limit + tier gating + caching
WORKSHOP_TOKENS=workshop-basic:alice:basic,workshop-premium:bob:premium \
  npm run dev:http
```

### Watch the cache work

Run `get_apod` twice for the same date inside 5 minutes. First call shows a `fetch:NASA API` span in Langfuse (~300-800 ms). Second call shows just a `cache:hit` event, no span — instant.

### Watch tier gating

```bash
# Basic — tools/list excludes get_neo_history and get_near_earth_objects
SESSION=$(curl -sS -i -X POST http://localhost:3300/mcp \
  -H "Authorization: Bearer workshop-basic" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1"}}}' \
  | tr -d '\r' | grep -i mcp-session-id | awk '{print $2}')

# Send initialized
curl -sS -o /dev/null -X POST http://localhost:3300/mcp \
  -H "Authorization: Bearer workshop-basic" -H "Mcp-Session-Id: $SESSION" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'

# tools/list — observe shorter list for basic
curl -sS -X POST http://localhost:3300/mcp \
  -H "Authorization: Bearer workshop-basic" -H "Mcp-Session-Id: $SESSION" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

### Watch rate limiting

Spam `ping` 15 times as basic (capacity 10):

```bash
for i in $(seq 1 15); do
  curl -sS -X POST http://localhost:3300/mcp \
    -H "Authorization: Bearer workshop-basic" -H "Mcp-Session-Id: $SESSION" \
    -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":$i,\"method\":\"tools/call\",\"params\":{\"name\":\"ping\"}}" \
    | grep -oE '"text":"[^"]{0,80}"' | head -1
done
```

You'll see the first 10 succeed and the next 5 return `Rate limit exceeded (10/min for tier 'basic')...`.

### `/health`

```bash
curl http://localhost:3300/health
# → {"status":"ok","sessions":2,"uptime_s":34}
```

## Exercise

1. **Cache invalidation.** Add a `nasa://cache/clear` resource that empties the cache (admin-tier only). What new tier do you add?
2. **Per-route rate limits.** Different tools deserve different limits — `summarize_apod` is expensive (sampling round trip), `ping` is free. Add a tool-level override.
3. **Redis-backed everything.** Replace the in-memory cache and rate-limit Maps with Redis. Same API surface, different storage.
4. **Stretch — JWT.** Replace `WORKSHOP_TOKENS` with a JWT verifier (`jose`). Tier becomes a JWT claim. The middleware shape doesn't change — just the lookup.
5. **Stretch — OpenTelemetry.** Add OTLP export alongside Langfuse so traces fan out to multiple observability backends.

## Common gotchas

- **The cache hides bugs.** A flaky upstream succeeds once, gets cached, and looks healthy forever. Add a `Cache-Control: no-cache` bypass for debugging, and short TTLs in development.
- **Rate limiting on `_meta`.** A retrying client may include the same request id; rate-limit by `(token, request-pattern)` instead of every JSON-RPC call if your client retries aggressively.
- **`disable()` is idempotent and silent.** If a tool is already disabled, calling disable() again is a no-op. If `enable()` is called somewhere else (no current code does), gating breaks. Keep one source of truth.
- **`/health` should never auth.** Probe traffic shouldn't need credentials. If you put auth on it, your orchestrator silently believes the service is dead.
- **Stateful HTTP + autoscaling = sticky sessions or a session store.** A pod scaling down evicts every session it owns. Plan for it: either pin clients (sticky), or move session state out of memory.

## You're done

The whole arc:

| | |
|---|---|
| Step 00 | TS scaffold |
| Step 01 | Hello world over stdio |
| Step 02 | First NASA tool with Zod |
| Step 03 | Tools deep dive — refactor + outputSchema |
| Step 04 | Resources — static + templated |
| Step 05 | Prompts — autocompletion via `completable()` |
| Step 06 | Observability with Langfuse |
| Step 07 | Streamable HTTP + CORS |
| Step 08 | Bearer auth + tier gating |
| Step 09 | Sampling, elicitation, roots |
| Step 10 | Caching, rate limiting, capability filtering, deployment |

`git checkout main` to see the master plan again. `git tag` lists every checkpoint. Use any of them as a starting point for your own server.

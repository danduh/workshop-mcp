# Step 06 — Observability with Langfuse (+ progress + cancellation)

> **You are on branch `06-observability`.** When you finish this step, run `git checkout 07-http-transport` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Understand why **production MCP observability lives outside the protocol**, not in `notifications/message`
- Have shipped a **Langfuse-instrumented server** with traces per tool call and child spans per upstream API request
- Use **`AsyncLocalStorage`** to propagate trace context across async boundaries without plumbing it through every function
- Know how to **respect cancellation** in long-running tools and emit **progress** the client can render

## Why Langfuse, not MCP-native logging?

MCP has a built-in `notifications/message` channel — useful for **client-facing logs** (showing log lines in the IDE in real time, filterable by level). It is **not** an observability platform: there's no search, no aggregation, no retention, no cost/latency dashboards, no replay.

For production telemetry you want a real platform. We use Langfuse:

| Concern | MCP `notifications/message` | Langfuse |
|---|---|---|
| Audience | The user, in their IDE | The operator, on a dashboard |
| Persistence | None — ephemeral | Searchable, retained |
| Structure | Free-form text | Trace → span → trace metadata, with timing and IO |
| LLM-aware | No | Yes — generations, tokens, costs |
| Replay | No | Full request/response replay |

We dropped the MCP-native logger in this step. **Progress and cancellation stay** — those are protocol-level UX features, not observability, and Langfuse can't replace them.

## What's new in this branch

```
src/util/langfuse.ts          ← NEW: Langfuse client + AsyncLocalStorage + instrumentTool helper
src/util/logger.ts            ← REMOVED: replaced by Langfuse
src/nasa/client.ts            ← every fetch becomes a child span of the active trace
src/server.ts                 ← graceful shutdown calls langfuse.shutdownAsync()
src/tools/*.ts                ← every tool handler wrapped with instrumentTool("name", fn)
.env.example                  ← LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY / LANGFUSE_HOST
package.json                  ← + langfuse@3.x
```

## Setup

```bash
# 1. Sign up — free tier at https://cloud.langfuse.com (or use a self-hosted instance)
# 2. Create a project, copy the public + secret keys.
# 3. Add to .env:
#      LANGFUSE_PUBLIC_KEY=pk-lf-…
#      LANGFUSE_SECRET_KEY=sk-lf-…
#      LANGFUSE_BASE_URL=https://cloud.langfuse.com   # or us.cloud.langfuse.com / your self-host
```

The code accepts `LANGFUSE_BASE_URL`, `LANGFUSE_BASEURL` (SDK default), and `LANGFUSE_HOST` — paste from any source.

If keys aren't set, the server logs `[langfuse] keys not set in .env — traces will not be sent` on startup and runs unchanged. If keys are set, you'll see `[langfuse] enabled — baseUrl=…` instead.

### Verify your setup before running the server

```bash
npm run test:trace
```

This script (in `scripts/test-trace.ts`) bypasses MCP entirely — it just creates one Langfuse trace with a child span and flushes. Useful for confirming your keys + base URL are correct *without* the MCP layer in the way. After it prints `✓ trace shipped`, refresh Langfuse → look for `workshop-mcp:test-trace`.

## The instrumentation layer — `src/util/langfuse.ts`

Three primitives:

```ts
const langfuse = new Langfuse({ publicKey, secretKey, baseUrl });
const parentStore = new AsyncLocalStorage<LangfuseTraceClient | LangfuseSpanClient>();

// 1. Wrap a tool handler so every call becomes a trace.
export function instrumentTool(name, handler) { /* ... */ }

// 2. Read the active trace/span from anywhere.
export function currentParent() { return parentStore.getStore(); }

// 3. Flush + close on shutdown.
export async function shutdown() { await langfuse?.shutdownAsync(); }
```

### `AsyncLocalStorage` — why?

Every NASA fetch needs to attach as a child span of "the trace this tool call started". We could plumb the trace through every function call, but that pollutes signatures and breaks utility libraries. Node's `AsyncLocalStorage` solves it: store the trace once at the top of the async tree, read it from anywhere underneath.

```ts
return parentStore.run(trace, async () => {
  // Anything in here, no matter how deeply nested, can call currentParent() and get this trace
  await getApod(args);  // NASA fetch inside picks it up automatically
});
```

This is the same pattern OpenTelemetry uses for context propagation — small, idiomatic, no magic.

### `instrumentTool` — one wrap per tool

```ts
server.registerTool(
  "ping",
  config,
  instrumentTool("ping", async () => ({ /* ... */ })),
);
```

The wrapper:

1. Starts a `langfuse.trace({ name: "tool:ping", input: args })`
2. Runs the handler inside `parentStore.run(trace, ...)`
3. Updates the trace with the result on success, or marks it as an error on `isError: true` / thrown exception
4. Returns the original result unchanged

If Langfuse isn't configured, `instrumentTool` is the identity function — zero overhead.

## NASA fetches as child spans — `src/nasa/client.ts`

```ts
async function fetchJson<T>(url, label, options): Promise<T> {
  const span = currentParent()?.span({
    name: `fetch:${label}`,
    input: { method: "GET", url: redact(url) },
  });

  try {
    const res = await fetch(url, { signal: options.signal });
    // …
    span?.end({ output: { status: res.status, duration_ms } });
    return data;
  } catch (err) {
    span?.end({ level: "ERROR", statusMessage: err.message });
    throw err;
  }
}
```

Three things to notice:

| | Why |
|---|---|
| **`currentParent()?.span(...)`** | `?.` lets the same code run with or without an active trace, and with or without Langfuse configured |
| **`redact(url)`** | The `api_key` query param shouldn't end up in your trace inputs — strip it before logging |
| **`span?.end(...)` in both branches** | Langfuse spans are open until you call `end`. Forgetting on the error path leaks open spans |

## Progress + cancellation — same as before

`get_neo_history` still:

- Sends `notifications/progress` between weekly chunks (so the IDE shows a progress bar)
- Checks `extra.signal.aborted` in the loop
- Passes `extra.signal` to `getNeoFeed`, which forwards to `fetch`

These are **protocol features for the client**, not observability for the operator. Both stay regardless of which telemetry platform you pick.

## Graceful shutdown — flushing the buffer

```ts
async function gracefulExit(signal): Promise<void> {
  console.error(`[workshop-mcp] ${signal} — flushing telemetry`);
  try { await shutdownLangfuse(); } catch (err) { /* … */ }
  process.exit(0);
}
process.on("SIGINT", () => void gracefulExit("SIGINT"));
process.on("SIGTERM", () => void gracefulExit("SIGTERM"));
```

Langfuse buffers events and flushes in batches. If the process exits without `flushAsync` / `shutdownAsync`, in-flight traces are lost. Stdio clients (Inspector, IDEs) usually send SIGTERM before killing — these handlers catch the window.

> Caveat: stdio servers running under an IDE may be SIGKILL'd if shutdown takes too long. For guaranteed delivery in a hot environment, run over HTTP (step 07) where you control the lifecycle.

## Run and test

```bash
npm run typecheck
npm run inspect
```

In Inspector, run any tool and then open Langfuse:

1. **`ping`** — should appear as a one-span trace named `tool:ping`.
2. **`get_apod`** with `date: "2024-01-01"` — `tool:get_apod` trace with two child spans: `fetch:NASA API` (the JSON call) and possibly the inner image fetch (if you choose to instrument it — exercise 1).
3. **`get_neo_history`** with `start_date: "2024-01-01", num_weeks: 3` — one trace, three sequential `fetch:NASA API` spans, each with `duration_ms` in its output.
4. **Cancel mid-run** — the in-flight span ends with `level: "ERROR"` and `statusMessage: "..."`.

Or pipe raw JSON-RPC and check the Langfuse dashboard:

```bash
printf '%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"cli","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_apod","arguments":{"date":"2024-01-01"}}}' \
| timeout 30 node_modules/.bin/tsx src/server.ts 2>/dev/null
```

Wait ~5 seconds for the buffer to flush, refresh Langfuse → you'll see `tool:get_apod` with its child fetch span.

## Exercise

1. **Wrap `get_apod`'s inner image fetch** in a Langfuse span. Hint: `currentParent()?.span({ name: "fetch:apod-image", input: { url } })`.
2. **Add a `metadata` field** on the root trace with the user's identity. (Spoiler: there's no auth yet — that's step 08. For now, log the request id.)
3. **Score a tool result.** Langfuse traces support `trace.score({ name, value })`. Add a heuristic score on `get_neo_history` — e.g., score 1.0 if cancellation worked cleanly, 0.0 if the run completed despite a cancel signal.
4. **Stretch**: instrument resources and prompts too. The pattern is the same — wrap their callbacks in a function that creates a trace.

## Common gotchas

- **`AsyncLocalStorage` and event handlers.** ALS context is preserved across `await`, but if you stash a callback into a `setTimeout` or attach a listener, the context is captured at *registration* time, not call time. Usually fine; occasionally surprising.
- **Forgetting to `.end()` a span.** It stays open in Langfuse, looking like a hung operation. Always `span?.end(...)` in both success and error paths — wrap with try/finally if the logic gets complex.
- **`api_key` in trace inputs.** Treat the whole `URL.searchParams` as untrusted from a leak-perspective. The `redact()` helper in `client.ts` is the pattern.
- **Stdio + flush.** If the parent IDE kills the child fast, traces in the buffer never ship. SIGTERM handlers help but aren't a guarantee. HTTP (step 07) is more controllable.
- **Cost.** Langfuse Cloud free tier covers basic workshop use. For production, watch the trace volume — every fetch is a span.

## Next

```bash
git checkout 07-http-transport
```

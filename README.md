# MCP Workshop — TypeScript + NASA Open APIs

A one-day, hands-on workshop on the [Model Context Protocol](https://modelcontextprotocol.io). Build a production-shaped MCP server in TypeScript, step by step, using [NASA's Open APIs](https://api.nasa.gov/) as the data source.

Each step is its own branch and tag — clone the repo, check out a tag, and you're at a known-good state.

## What you'll build

By the final tag (`v10`) you'll have an MCP server with:

- **8 tools** — APOD, NASA image search, near-Earth objects, multi-week NEO history, image summarisation via the client's LLM, image-to-disk save, plus `ping` and `whoami`
- **3 resources** — static missions catalog, templated image-by-id, templated EPIC-by-date
- **3 prompts** with autocompletion — explain APOD for kids, asteroid-week briefing, mission comparison
- **Two transports** — stdio (local IDE) and Streamable HTTP (multi-client, on port 3300)
- **Bearer-token auth** with two tiers (basic, premium) and tool gating
- **Bidirectional features** — sampling, elicitation, roots
- **Production patterns** — TTL cache, token-bucket rate limit, capability filtering, Docker
- **Observability** — every tool call traced in [Langfuse](https://langfuse.com), with NASA fetches as child spans

## Two ways to use this repo

### A. Walk the steps (the workshop)

Start at `00-starter`, do each step in order:

```bash
git clone https://github.com/danduh/workshop-mcp.git
cd workshop-mcp
git checkout 00-starter
# follow the per-branch README.md, then move to 01-hello-world, etc.
```

Every branch has its own `README.md` explaining what's new, the diff from the previous step, exercises, and gotchas.

### B. Jump to the finished server

Skip the journey, see the destination:

```bash
git clone https://github.com/danduh/workshop-mcp.git
cd workshop-mcp
git checkout v10
npm install
cp .env.example .env       # edit and fill in keys
npm run dev:http           # → http://localhost:3300/mcp
```

## Prerequisites

- **Node.js 20+** (we use native `fetch` and stable ESM)
- A free NASA API key from <https://api.nasa.gov/> (`DEMO_KEY` works for the first steps but is shared and rate-limited)
- An MCP-aware client: **MCP Inspector** (easiest), **VSCode 1.99+**, **Cursor**, **Claude Desktop**, or **Claude Code**
- Optional: a Langfuse project for traces (free tier at <https://cloud.langfuse.com>) — needed from step 06

## Quick start (any branch)

```bash
npm install                # one-time
cp .env.example .env       # configure keys
npm run dev                # stdio entry
# OR
npm run dev:http           # HTTP on port 3300
# OR
npm run inspect            # launches MCP Inspector pointed at your stdio server
```

## Connect from your client

| Client | How |
|---|---|
| **MCP Inspector** | `npm run inspect` |
| **VSCode / Cursor** | `cp .vscode/mcp.example.json .vscode/mcp.json` (the example has both stdio and HTTP entries) |
| **Claude Desktop** | Add a `mcpServers` block to `~/Library/Application Support/Claude/claude_desktop_config.json` |
| **Claude Code** | `claude mcp add workshop-mcp -- npx tsx /abs/path/to/src/server.ts` |

For HTTP with auth (step 08+), include a bearer token in your client config — see the per-branch README on `08-auth`.

## The branches

| # | Branch | Tag | What's new |
|---|---|---|---|
| 0 | `00-starter` | `v00` | TypeScript scaffold, MCP SDK installed |
| 1 | `01-hello-world` | `v01` | First stdio MCP server, single `ping` tool |
| 2 | `02-first-api-tool` | `v02` | First NASA call: `get_apod` with Zod input validation |
| 3 | `03-tools-deep-dive` | `v03` | Tools refactor, image search, NEO with `outputSchema` |
| 4 | `04-resources` | `v04` | Static catalog + two URI templates |
| 5 | `05-prompts` | `v05` | Prompts with `completable()` autocomplete |
| 6 | `06-observability` | `v06` | Langfuse tracing, progress notifications, cancellation |
| 7 | `07-http-transport` | `v07` | Streamable HTTP, sessions, CORS, port 3300 |
| 8 | `08-auth` | `v08` | Bearer-token auth, tier-based tool gating |
| 9 | `09-advanced` | `v09` | Sampling, elicitation, roots |
| 10 | `10-production` | `v10` | TTL cache, rate limit, capability filtering, Dockerfile |

The full plan and locked design decisions live in [WORKSHOP.md](./WORKSHOP.md).

## Tech stack

- **TypeScript** (ESM, NodeNext) with strict mode + `noUncheckedIndexedAccess`
- **`@modelcontextprotocol/sdk`** ^1.29
- **Zod** for input/output schemas
- **Express** for the HTTP transport
- **Langfuse** for observability
- **`tsx`** for dev runs without a build step
- **Node 20+** runtime

## Repo layout (at v10)

```
src/
├── server.ts             # stdio entry
├── server-http.ts        # HTTP entry (Express + StreamableHTTPServerTransport)
├── server-shared.ts      # createServer() factory used by both transports
├── nasa/client.ts        # cached, traced NASA API client
├── tools/                # one file per tool, each with register(server)
├── resources/            # one file per resource family
├── prompts/              # one file per prompt
├── auth/                 # bearer middleware, tier gating
├── data/                 # source-of-truth data (missions catalog)
└── util/                 # cache, rate-limit, langfuse, tool-error helpers
scripts/test-trace.ts     # standalone Langfuse smoke test
.vscode/mcp.example.json  # MCP client config — copy to mcp.json
.env.example              # NASA + Langfuse + workshop tokens
Dockerfile                # multi-stage Alpine build, non-root, HEALTHCHECK
```

## License

This is workshop material — feel free to fork, copy, adapt, teach. No warranty.

## See also

- **[WORKSHOP.md](./WORKSHOP.md)** — master plan and locked decisions
- **[MCP specification](https://modelcontextprotocol.io)** — the protocol itself
- **[`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk)** — the TypeScript SDK
- **[NASA Open APIs](https://api.nasa.gov/)** — the data source

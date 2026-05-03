# MCP Workshop — From Hello World to Production

A one-day, hands-on workshop building Model Context Protocol servers in TypeScript, using the [NASA Open APIs](https://api.nasa.gov/) as a real-world data source.

## Audience & format

- **Audience**: working developers (any stack, comfortable with TypeScript or willing to read it)
- **Duration**: ~7 working hours + breaks
- **Format**: instructor-led, branch-per-step. Each branch is a complete, runnable state.

## How to navigate the repo

The workshop is organised as one branch per step. Each branch contains the cumulative code up to that point plus a step-specific `README.md` explaining what's new and the exercises.

```
git clone <repo>
cd workshop-mcp
git checkout 00-starter      # begin here
```

Branches and tags are kept in sync (`v00` tag points at `00-starter` HEAD, etc.) so you can hard-reset to a known-good state at any time:

```
git checkout v03              # detached HEAD at the canonical state of step 3
```

## Day flow

| Block | Steps | Time | Theme |
|---|---|---|---|
| Morning 1 | 00 → 02 | 90 min | Setup, first stdio server, first NASA call |
| Morning 2 | 03 → 04 | 120 min | Tools depth + Resources |
| Lunch | — | 60 min | — |
| Afternoon 1 | 05 → 06 | 90 min | Prompts + observability |
| Afternoon 2 | 07 → 08 | 90 min | HTTP transport + bearer auth |
| Stretch | 09 → 10 | 60 min | Sampling/elicitation/roots, production patterns |

## Steps

| # | Branch | Tag | What's new |
|---|---|---|---|
| 0 | `00-starter` | `v00` | TypeScript scaffold, MCP SDK installed, empty server |
| 1 | `01-hello-world` | `v01` | One `ping` tool over stdio, Inspector + VSCode setup |
| 2 | `02-first-api-tool` | `v02` | First NASA call: `get_apod` with Zod input validation |
| 3 | `03-tools-deep-dive` | `v03` | NASA Image Library search, near-Earth objects, `outputSchema` |
| 4 | `04-resources` | `v04` | Static, templated, and dynamic resources |
| 5 | `05-prompts` | `v05` | Prompts with arguments and completions |
| 6 | `06-observability` | `v06` | Logging, progress notifications, cancellation |
| 7 | `07-http-transport` | `v07` | Streamable HTTP transport alongside stdio |
| 8 | `08-auth` | `v08` | Bearer-token auth, per-request context, tool gating |
| 9 | `09-advanced` | `v09` | Sampling, elicitation, roots |
| 10 | `10-production` | `v10` | Caching, rate limiting, capability filtering, deploy notes |

## Prerequisites

- **Node.js 20+** (we use native `fetch`, stable ESM)
- **npm** (or pnpm/yarn — examples use npm)
- An IDE with MCP support: **VSCode** (canonical for this workshop), Cursor, or Claude Desktop
- A free [NASA API key](https://api.nasa.gov/) — `DEMO_KEY` works to start, but rate limits to 30/hour, 50/day across all callers
- Basic TypeScript familiarity

## Locked design decisions

These are fixed across the workshop — referenced in step READMEs.

- **Transport**: stdio for steps 1–6, Streamable HTTP added in step 7
- **Validation**: Zod for all tool/prompt inputs
- **Resources** (step 4):
  - Static: `nasa://missions` — hardcoded mission catalog
  - Template: `nasa://images/{nasa_id}` — NASA Image Library item: metadata + asset URLs
  - Template: `nasa://epic/{date}` — EPIC daily image metadata
- **Auth** (step 8): bearer token, validated against an env-configured allowlist, used to gate tools by tier. Pattern mirrors the real-world case where a bearer represents user identity and is forwarded to (or exchanged for credentials at) the upstream API.

## Reference links

- [MCP specification](https://modelcontextprotocol.io)
- [TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [Inspector](https://github.com/modelcontextprotocol/inspector)
- [NASA Open APIs](https://api.nasa.gov/)

# MCP Workshop

A one-day, hands-on workshop on the [Model Context Protocol](https://modelcontextprotocol.io) — building an MCP server in TypeScript that exposes the [NASA Open APIs](https://api.nasa.gov/) to LLM clients.

## Start here

```bash
git clone <repo-url> workshop-mcp
cd workshop-mcp
git checkout 00-starter
```

Then read [WORKSHOP.md](./WORKSHOP.md) for the full plan and follow the `README.md` on each branch.

## Branches

Each step is a branch (and a tag) that builds on the previous one:

| # | Branch | Theme |
|---|---|---|
| 0 | `00-starter` | TypeScript scaffold |
| 1 | `01-hello-world` | First stdio MCP server |
| 2 | `02-first-api-tool` | First NASA tool |
| 3 | `03-tools-deep-dive` | Multiple tools, errors |
| 4 | `04-resources` | Static + templated resources |
| 5 | `05-prompts` | Prompts with completions |
| 6 | `06-observability` | Logging, progress, cancellation |
| 7 | `07-http-transport` | Streamable HTTP |
| 8 | `08-auth` | Bearer token + tool gating |
| 9 | `09-advanced` | Sampling, elicitation, roots |
| 10 | `10-production` | Caching, rate limit, deploy |

## Prerequisites

- Node.js 20+
- A NASA API key from <https://api.nasa.gov/> (free, instant; `DEMO_KEY` works for the first few steps)
- VSCode, Cursor, or Claude Desktop

See [WORKSHOP.md](./WORKSHOP.md) for the complete plan.

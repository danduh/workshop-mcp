# Step 00 — Starter scaffold

> **You are on branch `00-starter`.** When you finish this step, run `git checkout 01-hello-world` to continue.
> The master plan lives in [WORKSHOP.md](./WORKSHOP.md).

## Learning objectives

By the end of this step you will:

- Have a working TypeScript project with the MCP SDK installed
- Understand the runtime layout we'll use for every subsequent step
- Have your `.env` set up with a NASA API key

## What's in this branch

```
.
├── .env.example
├── .gitignore
├── package.json          # @modelcontextprotocol/sdk, zod, dotenv
├── tsconfig.json         # NodeNext (ESM), strict
├── src/
│   └── server.ts         # placeholder — replaced in step 01
├── README.md
└── WORKSHOP.md
```

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Create your local env file
cp .env.example .env

# 3. (Optional) Get a NASA API key — DEMO_KEY works for now
#    https://api.nasa.gov/
#    Edit .env and replace DEMO_KEY with your key.
```

## Verify the toolchain

```bash
# TypeScript compiles cleanly
npm run typecheck

# tsx can run a TS file directly
npm run dev
# → Workshop starter scaffold ready. Continue with: git checkout 01-hello-world
```

If both commands succeed, you're ready for step 01.

> The message is written to **stderr**. The stdio transport we'll wire up in step 01 reserves stdout for JSON-RPC traffic — `console.log` would corrupt it. Get used to logging via `console.error` from server code.

## Key choices in this step

| Choice | Reason |
|---|---|
| **ESM (`"type": "module"`, NodeNext)** | the MCP SDK ships ESM-only — match it |
| **`tsx` for dev** | runs `.ts` directly with no build step — fastest feedback loop |
| **`strict` + `noUncheckedIndexedAccess`** | catches the bugs that bite hardest in tool input handling |
| **`zod`** (used from step 02) | the SDK accepts Zod schemas directly for tool input validation |
| **No framework** | the SDK is small enough to use directly. We'll structure with plain TS modules — keeps the focus on MCP, not framework wiring. |

## Exercise

There's nothing to build yet — but make sure `npm install` completes and `npm run typecheck` exits clean before the room moves on. If you hit problems now, they compound later.

## Next

```bash
git checkout 01-hello-world
```

import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  Langfuse,
  type LangfuseTraceClient,
  type LangfuseSpanClient,
} from "langfuse";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { checkRateLimit } from "./rate-limit.js";

type Parent = LangfuseTraceClient | LangfuseSpanClient;

/**
 * Construct the Langfuse client from env. Returns null if keys aren't set —
 * all wrapper functions become no-ops so the server runs unchanged.
 */
function createClient(): Langfuse | null {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
  const secretKey = process.env.LANGFUSE_SECRET_KEY;
  if (!publicKey || !secretKey) {
    console.error("[langfuse] keys not set in .env — traces will not be sent");
    return null;
  }
  // The base URL is annoyingly inconsistent across Langfuse SDKs:
  //   LANGFUSE_BASE_URL  — common convention, recommended in our .env.example
  //   LANGFUSE_BASEURL   — what the langfuse JS SDK auto-reads internally
  //   LANGFUSE_HOST      — what the Python SDK uses
  // We honour all three so attendees can paste config from any source.
  const baseUrl =
    process.env.LANGFUSE_BASE_URL ||
    process.env.LANGFUSE_BASEURL ||
    process.env.LANGFUSE_HOST ||
    undefined;

  console.error(`[langfuse] enabled — baseUrl=${baseUrl ?? "<sdk default>"}`);
  return new Langfuse({ publicKey, secretKey, baseUrl });
}

export const langfuse = createClient();

/**
 * AsyncLocalStorage carries the current trace/span across awaits so child
 * spans (NASA fetches, etc.) attach to the right parent without explicit
 * plumbing through every function.
 */
const parentStore = new AsyncLocalStorage<Parent>();

export function currentParent(): Parent | undefined {
  return parentStore.getStore();
}

/**
 * Permissive handler shape — covers `() => …`, `(args) => …`, and
 * `(args, extra) => …`. The constraint on the return type is what gives
 * TypeScript the context to narrow tool-result literals like `type: "text"`.
 *
 * `any` (not `unknown`) for the parameters is deliberate: handlers destructure
 * their args (`async ({ date }) => …`) and read fields off `extra.signal`.
 * Zod validates args at runtime via the SDK, so we lose nothing functional.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ToolHandler = (args?: any, extra?: any) => Promise<CallToolResult>;

/**
 * Wrap a tool handler so each call:
 *   1. Passes the tier-based rate limit (returns isError 429-equivalent if not).
 *   2. Becomes a Langfuse trace with input/output/error captured.
 *
 * Tools opt in just by being registered with this wrapper — no per-tool config.
 */
export function instrumentTool<H extends ToolHandler>(toolName: string, handler: H): H {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrapped = (async (args?: any, extra?: any): Promise<CallToolResult> => {
    // Rate limit check happens BEFORE Langfuse trace creation — denied calls
    // shouldn't show up as full traces, just as cheap events on the parent.
    const rl = checkRateLimit(extra?.authInfo);
    if (!rl.ok) {
      currentParent()?.event({
        name: "rate-limit:denied",
        input: { tool: toolName, clientId: extra?.authInfo?.clientId },
        metadata: { reason: rl.reason },
      });
      return {
        isError: true,
        content: [{ type: "text", text: rl.reason }],
      };
    }

    if (!langfuse) {
      return (handler as ToolHandler)(args, extra);
    }

    const requestId = extra?.requestId as unknown;
    const clientId = extra?.authInfo?.clientId as unknown;
    const trace = langfuse.trace({
      name: `tool:${toolName}`,
      input: args,
      userId: typeof clientId === "string" ? clientId : undefined,
      metadata: requestId !== undefined ? { requestId } : undefined,
    });
    return parentStore.run(trace, async () => {
      try {
        const result = await (handler as ToolHandler)(args, extra);
        if (result.isError) {
          trace.update({
            output: result,
            metadata: { isError: true, errorText: extractErrorText(result) },
          });
        } else {
          trace.update({ output: result });
        }
        return result;
      } catch (err) {
        trace.update({
          metadata: { thrown: true, error: err instanceof Error ? err.message : String(err) },
        });
        throw err;
      }
    });
  }) as H;

  return wrapped;
}

function extractErrorText(result: CallToolResult): string | undefined {
  const block = result.content?.[0] as { text?: unknown } | undefined;
  return typeof block?.text === "string" ? block.text.slice(0, 200) : undefined;
}

/** Flush pending events. Call before process exit. */
export async function flush(): Promise<void> {
  if (langfuse) await langfuse.flushAsync();
}

/** Flush + close. Call on SIGINT/SIGTERM. */
export async function shutdown(): Promise<void> {
  if (langfuse) await langfuse.shutdownAsync();
}

import { NasaApiError } from "../nasa/client.js";

export type ToolErrorResult = {
  isError: true;
  content: [{ type: "text"; text: string }];
};

/**
 * Convert a thrown error into an MCP tool error result.
 *
 * `isError: true` is the convention for "the tool ran but the operation failed
 * semantically" — the LLM still sees the message as content and can decide what
 * to do. This is *different from* throwing a JSON-RPC error: those abort the
 * tool call entirely and the model can't easily recover.
 *
 * Rule of thumb: throw for protocol/validation/programmer errors; return
 * `toolError(...)` for upstream-API failures the LLM might want to react to.
 */
export function toolError(err: unknown): ToolErrorResult {
  let text: string;
  if (err instanceof NasaApiError) {
    const body = (err.body ?? "").trim();
    text = body
      ? `NASA API ${err.status}: ${body.slice(0, 300)}`
      : `NASA API ${err.status}: ${err.message}`;
  } else if (err instanceof Error) {
    text = err.message;
  } else {
    text = String(err);
  }
  return {
    isError: true,
    content: [{ type: "text", text }],
  };
}

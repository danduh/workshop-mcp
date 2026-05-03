import type { NextFunction, Request, Response } from "express";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { lookupToken } from "./tokens.js";

/**
 * Extract `Authorization: Bearer <token>`, validate it, and attach an SDK-shaped
 * `AuthInfo` to `req.auth`. The `StreamableHTTPServerTransport` reads `req.auth`
 * and propagates it as `extra.authInfo` in tool/resource/prompt handlers.
 *
 * Errors are returned as JSON-RPC error responses, not plain HTTP errors —
 * that way clients that don't understand 401 still see a structured error.
 */
export function bearerAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401)
      .set("WWW-Authenticate", 'Bearer realm="workshop-mcp"')
      .json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: missing or malformed Bearer token" },
        id: null,
      });
    return;
  }

  const token = match[1]!;
  const info = lookupToken(token);
  if (!info) {
    res.status(401)
      .set("WWW-Authenticate", 'Bearer realm="workshop-mcp", error="invalid_token"')
      .json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: invalid Bearer token" },
        id: null,
      });
    return;
  }

  // The SDK's AuthInfo shape uses scopes as the primary authorization signal.
  // We map our tiers to scope strings AND keep the raw tier in `extra` for
  // ergonomic access in handlers.
  const authInfo: AuthInfo = {
    token: info.token,
    clientId: info.user,
    scopes: [`tier:${info.tier}`],
    extra: { tier: info.tier },
  };

  (req as Request & { auth?: AuthInfo }).auth = authInfo;
  next();
}

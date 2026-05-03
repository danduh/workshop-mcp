// Standalone Langfuse smoke test — no MCP, no NASA, just a trace.
// Run with:  npx tsx scripts/test-trace.ts
//
// Verifies the env vars resolve correctly and a trace lands in your dashboard.

import "dotenv/config";
import { Langfuse } from "langfuse";

const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
const secretKey = process.env.LANGFUSE_SECRET_KEY;
const baseUrl =
  process.env.LANGFUSE_BASE_URL ||
  process.env.LANGFUSE_BASEURL ||
  process.env.LANGFUSE_HOST ||
  undefined;

if (!publicKey || !secretKey) {
  console.error("✗ LANGFUSE_PUBLIC_KEY and/or LANGFUSE_SECRET_KEY missing.");
  process.exit(1);
}

console.log("publicKey :", publicKey.slice(0, 8) + "…");
console.log("secretKey :", secretKey.slice(0, 8) + "…");
console.log("baseUrl   :", baseUrl ?? "<sdk default — cloud.langfuse.com>");

const langfuse = new Langfuse({ publicKey, secretKey, baseUrl });

const trace = langfuse.trace({
  name: "workshop-mcp:test-trace",
  input: { source: "scripts/test-trace.ts", at: new Date().toISOString() },
  metadata: { kind: "smoke-test" },
});

const span = trace.span({
  name: "fake-work",
  input: { step: 1 },
});
await new Promise((r) => setTimeout(r, 50));
span.end({ output: { ok: true, ms: 50 } });

trace.update({
  output: { sent: true, note: "if you see this in Langfuse, the integration works" },
});

console.log("flushing…");
await langfuse.shutdownAsync();
console.log("✓ trace shipped — refresh your Langfuse dashboard, look for 'workshop-mcp:test-trace'");

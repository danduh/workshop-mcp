// Step 00 — starter scaffold.
//
// In step 01 (`01-hello-world`) we will replace this with a real MCP
// server that exposes a `ping` tool over stdio.
//
// For now this just verifies that the toolchain is wired up:
//   npm run typecheck   # tsc --noEmit
//   npm run dev         # tsx src/server.ts
//
// Logs go to stderr — stdio transport requires stdout to carry only
// JSON-RPC traffic, so don't `console.log` from server code.
console.error("Workshop starter scaffold ready. Continue with: git checkout 01-hello-world");

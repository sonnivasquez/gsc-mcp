import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("the POSIX MCP smoke accepts fragmented JSON-RPC replies in either order", {
  skip: process.platform === "win32" && "requires a POSIX shell",
}, () => {
  const run = spawnSync("sh", ["scripts/test-mcp.sh", "fixtures/mcp-smoke-server.mjs", process.execPath], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    encoding: "utf8",
    timeout: 25_000,
  });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /test:mcp OK: 34 tools/);
});

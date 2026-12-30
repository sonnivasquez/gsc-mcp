#!/bin/sh
# test:mcp — stdio smoke against a built server entrypoint.
# Usage: scripts/test-mcp.sh [entry] [runtime]
# Defaults: dist/index.js via bun (primary). Pass explicit `node` for the Node secondary. No credentials, no network.
set -eu

ENTRY="${1:-dist/index.js}"
RUNTIME="${2:-bun}"

if [ ! -f "$ENTRY" ]; then
  echo "test:mcp: missing entry $ENTRY (run build first)" >&2
  exit 1
fi

OUT="$("$RUNTIME" "$ENTRY" --version 2>/dev/null)"
if [ "$OUT" != "1.4.0" ]; then
  echo "test:mcp: --version returned '$OUT', expected 1.4.0" >&2
  exit 1
fi

export ENTRY RUNTIME
"$RUNTIME" -e '
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const entry = process.env.ENTRY;
const runtime = process.env.RUNTIME;
const env = { ...process.env };
for (const k of Object.keys(env)) if (k.startsWith("GSC_")) delete env[k];
env.GSC_AUTH_MODE = "oauth";
env.GSC_UPDATE_CHECK = "0";
const child = spawn(runtime, [entry], { env, stdio: ["pipe", "pipe", "ignore"] });
const send = (m) => child.stdin.write(JSON.stringify(m) + "\n");
const results = new Map();
const timer = setTimeout(() => finish(new Error("timed out waiting for responses")), 20000);
function finish(error) {
  clearTimeout(timer);
  child.kill();
  if (error) console.error("test:mcp:", error.message);
  process.exit(error ? 1 : 0);
}
child.on("error", finish);
child.stdin.on("error", finish);
child.on("close", () => finish(new Error("server closed before completing the handshake")));
createInterface({ input: child.stdout }).on("line", (line) => {
  if (!line.trim()) return;
  try {
    const msg = JSON.parse(line);
    if (msg.jsonrpc !== "2.0") throw new Error("non-JSON-RPC line on stdout");
    if (msg.id === undefined) return;
    if (msg.error || !msg.result) throw new Error("invalid response for request " + msg.id);
    results.set(msg.id, msg.result);
    if (msg.id === 1) {
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "gsc_capabilities", arguments: {} } });
    }
    if (!results.has(1) || !results.has(2) || !results.has(3)) return;
    const tools = results.get(2).tools;
    if (tools.length !== 34) throw new Error("tools/list: " + tools.length + ", expected 34");
    const text = JSON.parse(results.get(3).content[0].text);
    if (text.data.tools.length !== 34) throw new Error("capabilities: " + text.data.tools.length + ", expected 34");
    console.log("test:mcp OK: " + tools.length + " tools, capabilities roundtrip works (" + runtime + ")");
    finish();
  } catch (error) {
    finish(error);
  }
});
send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test-mcp", version: "0" } } });
'

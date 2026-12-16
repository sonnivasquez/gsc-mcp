// A line-delimited server that completes the shorter request first.
import { createInterface } from "node:readline";
import { CLI_VERSION } from "../dist/version.js";

if (process.argv.includes("--version")) {
  console.log(CLI_VERSION);
  process.exit(0);
}

const tools = Array.from({ length: 34 }, (_, i) => ({ name: "tool_" + i }));
const reply = (id, result) => JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n";
const input = createInterface({ input: process.stdin });
for await (const line of input) {
  const { id, method } = JSON.parse(line);
  if (method === "initialize") {
    process.stdout.write(reply(id, { protocolVersion: "2024-11-05", capabilities: { tools: {} } }));
  }
  if (method === "tools/call") {
    const result = { content: [{ type: "text", text: JSON.stringify({ data: { tools } }) }] };
    const frame = reply(id, result);
    process.stdout.write(frame.slice(0, 32));
    await new Promise(resolve => setTimeout(resolve, 25));
    process.stdout.write(frame.slice(32));
    await new Promise(resolve => setTimeout(resolve, 25));
    process.stdout.write(reply(2, { tools }));
  }
}

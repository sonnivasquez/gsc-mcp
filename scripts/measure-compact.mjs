// Usage: node scripts/measure-compact.mjs /path/to/unpacked-v1.3.2
// The reference needs dist/ and the same dependencies as scripts/measure-mcp.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { analytics, overview, cases, collect, compareResults, runOffline } from "../fixtures/compact-cases.mjs";

assert.ok(process.argv[2], "Provide a trusted v1.3.2 release directory");
const directory = resolve(process.argv[2]);
assert.equal(JSON.parse(readFileSync(join(directory, "package.json"), "utf8")).version, "1.3.2");

const reference = await runOffline(directory, async (client, options) => {
  const { tools } = await client.listTools(undefined, options);
  assert.ok(!tools.some(t => t.inputSchema.properties.compact), "Use the unmodified v1.3.2 release");
  return collect(client, options);
});
const { normal, compact } = await runOffline(process.cwd(), async (client, options) => ({
  normal: await collect(client, options),
  compact: await collect(client, options, true),
}));
compareResults(reference, normal);
compareResults(normal, compact);

// Test dual output with the installed MCP SDK in isolation. Replay the same
// compact results so the experiment cannot perform another provider request.
async function replay() {
  const server = new McpServer({ name: "output-experiment", version: "1" });
  const client = new Client({ name: "output-test", version: "1" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  const row = z.looseObject({
    keys: z.array(z.string()), clicks: z.number(), impressions: z.number(), ctr: z.number(),
    position: z.number().optional(),
  });
  const data = {
    [analytics]: z.looseObject({ rows: z.array(row), dimensions: z.array(z.string()) }),
    [overview]: z.looseObject({
      totals: z.looseObject({ clicks: z.number(), impressions: z.number(), ctr: z.number().nullable() }),
      timeline: z.array(row).optional(),
    }),
  };
  for (const name of [analytics, overview]) {
    server.registerTool(name, {
      inputSchema: { label: z.string() },
      outputSchema: z.looseObject({
        schemaVersion: z.literal("1.0"),
        status: z.enum(["ok", "partial", "error"]),
        data: data[name].nullable(),
        meta: z.looseObject({ warnings: z.array(z.looseObject({ code: z.string(), message: z.string() })) }),
        error: z.looseObject({ code: z.string(), message: z.string() }).optional(),
      }),
    }, ({ label }) => {
      const result = compact[label];
      return { ...result, structuredContent: JSON.parse(result.content[0].text) };
    });
  }
  const dual = {};
  try {
    await server.connect(left);
    await client.connect(right);
    const { tools } = await client.listTools();
    assert.equal(tools.filter(tool => tool.outputSchema).length, 2);
    for (const [label, name] of cases) {
      const result = await client.callTool({ name, arguments: { label } });
      assert.ok(!result.isError, label + " " + result.content[0].text.slice(0, 120));
      assert.deepEqual(result.content, compact[label].content);
      assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text));
      dual[label] = result;
    }
    // A valid overview must fail the analytics output schema.
    const mismatch = await client.callTool({ name: analytics, arguments: { label: "overview90" } });
    assert.equal(mismatch.isError, true);
    return dual;
  } finally {
    await client.close();
    await server.close();
  }
}

const dual = await replay();
function measure(result) {
  // Keep the request ID width fixed when comparing serialized stdio replies.
  return {
    text: Buffer.byteLength(result.content[0].text),
    result: Buffer.byteLength(JSON.stringify(result)),
    rpc: Buffer.byteLength(JSON.stringify({ jsonrpc: "2.0", id: 1, result }) + "\n"),
  };
}
const bytes = {};
for (const [label] of cases) {
  const sizes = {
    reference: measure(reference[label]), normal: measure(normal[label]),
    compact: measure(compact[label]), dual: measure(dual[label]),
  };
  assert.deepEqual(sizes.reference, sizes.normal, label);
  assert.ok(sizes.compact.text < sizes.normal.text && sizes.compact.rpc < sizes.normal.rpc, label);
  assert.ok(sizes.dual.rpc > sizes.compact.rpc, label);
  bytes[label] = sizes;
}
console.log(JSON.stringify({ node: process.version, reference: "v1.3.2", bytes }, null, 2));

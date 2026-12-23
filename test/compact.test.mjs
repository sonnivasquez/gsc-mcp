import assert from "node:assert/strict";
import test from "node:test";
import { analytics, overview, cases, collect, compareResults, runOffline } from "../fixtures/compact-cases.mjs";
import { MCP_TEST_TIMEOUT_MS } from "./helpers/mcp-client.mjs";

test("compact is opt-in, lossless and does not make extra provider calls", { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  await runOffline(process.cwd(), async (client, options) => {
    const { tools } = await client.listTools(undefined, options);
    for (const name of [analytics, overview]) {
      const tool = tools.find(item => item.name === name);
      assert.equal(tool.outputSchema, undefined);
      assert.equal(tool.inputSchema.properties.compact.type, "boolean");
      const args = cases.find(item => item[1] === name)[2];
      const invalid = await client.callTool({ name, arguments: { ...args, compact: "true" } }, undefined, options);
      assert.equal(invalid.isError, true);
    }
    const normal = await collect(client, options);
    compareResults(normal, await collect(client, options, false));
    const compact = await collect(client, options, true);
    compareResults(normal, compact);
    const parsed = key => JSON.parse(compact[key].content[0].text);
    for (const key of ["analytics200", "overview90"]) {
      assert.ok(Buffer.byteLength(compact[key].content[0].text) < Buffer.byteLength(normal[key].content[0].text));
      assert.ok(Buffer.byteLength(JSON.stringify(compact[key])) < Buffer.byteLength(JSON.stringify(normal[key])));
    }
    assert.equal(parsed("analytics200").data.rows.length, 200);
    const limited = parsed("byteLimit");
    assert.ok(limited.meta.coverage.truncatedByProduct);
    assert.equal(limited.meta.coverage.fetchedRows, 200);
    assert.ok(limited.data.rows.length > 0 && limited.data.rows.length < 200);
    assert.equal(limited.data.rows.length, limited.meta.coverage.returnedRows);
    assert.equal(parsed("analytics200").data.rows[0].keys[0], 'café  "azul" ☕ 0');
    assert.equal(parsed("overview90").data.timeline.length, 90);
    assert.equal(parsed("overview90").data.totals.clicks, 150);
    assert.ok(parsed("overview90").data.comparison.baselinePeriod);
    assert.equal(parsed("noObservations").data.totals.ctr, null);
    assert.equal(parsed("totals").data.timeline, undefined);
    assert.equal(parsed("aiTotals").data.rows[0].position, undefined);
    assert.deepEqual(parsed("empty").data.rows, []);
    assert.equal(parsed("denied").error.code, "PROPERTY_NOT_ALLOWED");
    const { data, meta } = parsed("capped");
    assert.equal(meta.coverage.returnedRows, 3);
    assert.equal(meta.coverage.fetchedRows, 12);
    assert.ok(meta.coverage.truncatedByProduct);
    assert.ok(meta.warnings.some(w => w.code === "SOURCE_LIMIT"));
    assert.ok(meta.warnings.some(w => w.code === "PROVISIONAL_DATA"));
    assert.equal(data.rows[0].ctr, 0.2);
    const rows = [];
    let cursor;
    for (let page = 0; page < 3; page++) {
      const result = await client.callTool({
        name: "gsc_get_dataset", arguments: { datasetId: meta.datasetId, cursor, limit: 4 },
      }, undefined, options);
      const next = JSON.parse(result.content[0].text);
      assert.equal(next.meta.googleDataAttempts, 0);
      assert.equal(next.data.expiresAt, meta.datasetExpiresAt);
      rows.push(...next.data.rows);
      cursor = next.data.nextCursor;
      if (page < 2) assert.ok(cursor);
    }
    assert.equal(cursor, null);
    assert.deepEqual(rows.map(row => row.clicks), Array.from({ length: 12 }, (_, i) => 200 - i));
  });
});

// Run with Node from a checkout with dependencies installed. Optional argument:
// a trusted unpacked release directory with dist/ and the same dependencies.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createMcpClientRunner } from "../test/helpers/mcp-client.mjs";
import { npmCommand } from "./npm-command.mjs";

const cwd = resolve(process.argv[2] ?? ".");
const server = fileURLToPath(new URL("../fixtures/baseline-server.mjs", import.meta.url));
const run = createMcpClientRunner({
  makeTransport: opts => new StdioClientTransport({ ...opts, cwd, args: [server] }),
});
const siteUrl = "sc-domain:allowed.example";
const env = { GSC_SITE_URLS: siteUrl, GSC_UPDATE_CHECK: "0", GSC_ACCESS_MODE: "readonly", GSC_TELEMETRY: "0" };
const samples = [];
const latency = [];
const responseBytes = {};
const bytes = result => Buffer.byteLength(JSON.stringify(result));
const npm = npmCommand();
const invoke = args => execFileSync(npm.command, [...npm.args, ...args], { cwd, encoding: "utf8" });
function measurePackage() {
  const cache = mkdtempSync(join(tmpdir(), "gsc-measure-"));
  try {
    const report = JSON.parse(invoke(["pack", "--json", "--dry-run", "--offline", "--ignore-scripts", "--cache", cache]));
    const pkg = Array.isArray(report) ? report[0] : report["@sonnivasquez/gsc-mcp"];
    assert.ok(pkg?.size > 0 && pkg.unpackedSize > 0);
    return pkg;
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
}
const pkg = measurePackage();

for (let i = 0; i < 5; i++) {
  const start = performance.now();
  await run({ name: "offline-baseline", env }, async (client, options) => {
    samples.push(Math.round(performance.now() - start));
    for (let j = 0; j < 11; j++) {
      const before = performance.now();
      const result = await client.callTool({ name: "gsc_capabilities", arguments: {} }, undefined, options);
      if (j) latency.push(performance.now() - before);
      assert.equal(JSON.parse(result.content[0].text).status, "ok");
    }
    if (i) return;
    const list = await client.listTools(undefined, options);
    assert.equal(list.tools.length, 34);
    responseBytes.toolsList = bytes(list);
    async function call(label, name, args) {
      const result = await client.callTool({ name, arguments: args }, undefined, options);
      responseBytes[label] = bytes(result);
      return JSON.parse(result.content[0].text);
    }
    assert.equal((await call("capabilities", "gsc_capabilities", {})).status, "ok");
    const day = date => ({ siteUrl, startDate: date, endDate: date });
    const period = day("2026-08-01");
    const query = (label, extra) => call(label, "gsc_search_analytics", { ...period, dimensions: ["query"], ...extra });
    const full = await query("rows");
    assert.equal(full.status, "ok");
    assert.equal(full.data.rows.length, 5);
    const empty = await query("empty", day("2026-08-02"));
    assert.equal(empty.status, "ok");
    assert.deepEqual(empty.data.rows, []);
    const denied = await query("error", { siteUrl: "sc-domain:denied.example" });
    assert.equal(denied.error.code, "PROPERTY_NOT_ALLOWED");
    assert.equal(denied.meta.googleDataAttempts, 0);
    const short = await query("truncated", { resultLimit: 2 });
    assert.equal(short.meta.coverage.truncatedByProduct, true);
    assert.deepEqual(short.data.rows, full.data.rows.slice(0, 2));
    const pages = [];
    let cursor;
    for (const n of [1, 2, 3]) {
      const page = await call("page" + n, "gsc_get_dataset", { datasetId: short.meta.datasetId, cursor, limit: 2 });
      assert.equal(page.meta.googleDataAttempts, 0);
      assert.equal(page.data.rows.length, n === 3 ? 1 : 2);
      pages.push(...page.data.rows);
      cursor = page.data.nextCursor;
      if (n < 3) assert.ok(cursor);
    }
    assert.equal(cursor, null);
    assert.deepEqual(pages, full.data.rows.map(({ keys, ...row }) => ({ query: keys[0], ...row })));
    const overview = await call("overview", "gsc_performance_overview", period);
    assert.equal(overview.status, "ok");
    assert.equal(overview.data.totals.clicks, 150);
  });
}

// Exercise cancellation directly at the request boundary. MCP clients may
// discard replies for cancelled requests, so there is no payload to measure.
const { RequestBudget } = await import(pathToFileURL(join(cwd, "dist/gsc/budget.js")));
const budget = new RequestBudget();
const controller = new AbortController();
let attempt;
await assert.rejects(budget.run(async (_, signal) => {
  attempt = signal;
  await new Promise(resolve => {
    signal.addEventListener("abort", resolve, { once: true });
    queueMicrotask(() => controller.abort());
  });
}, { signal: controller.signal }), { code: "CANCELLED" });
assert.equal(attempt.aborted, true);
assert.equal(budget.attemptsUsed, 1);

latency.sort((a, b) => a - b);
const quantile = q => Number(latency[Math.ceil(latency.length * q) - 1].toFixed(3));
console.log(JSON.stringify({
  capabilitiesMs: { samples: latency.length, p50: quantile(0.5), p95: quantile(0.95) },
  version: pkg.version, node: process.version, npm: invoke(["--version"]).trim(),
  platform: process.platform, arch: process.arch,
  packageBytes: { packed: pkg.size, unpacked: pkg.unpackedSize },
  connectMs: { samples, median: [...samples].sort((a, b) => a - b)[2] },
  responseBytes, cancellation: { code: "CANCELLED", attempts: budget.attemptsUsed },
}, null, 2));

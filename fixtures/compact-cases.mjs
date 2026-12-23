// Shared by the offline regression suite and the cross-version comparison.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createMcpClientRunner } from "../test/helpers/mcp-client.mjs";

export const analytics = "gsc_search_analytics";
export const overview = "gsc_performance_overview";
const siteUrl = "sc-domain:allowed.example";
const day = date => ({ siteUrl, startDate: date, endDate: date });
const short = { ...day("2026-08-01"), dimensions: ["query"] };
const filtered = {
  ...day("2026-08-03"), dimensions: ["query", "country"], dataState: "all", resultLimit: 200,
  filters: [{ dimension: "device", operator: "equals", expression: "MOBILE" }],
  filterLists: [{ dimension: "country", expressions: ["PER", "MEX"] }],
};
export const cases = [
  ["analytics200", analytics, filtered, 1],
  ["byteLimit", analytics, { ...filtered, ...day("2026-08-04") }, 1],
  ["capped", analytics, { ...filtered, maxFetchRows: 12, resultLimit: 3 }, 1],
  ["empty", analytics, { ...short, ...day("2026-08-02") }, 1],
  ["aiTotals", analytics, { ...short, scope: "generativeAi", dimensions: [] }, 1],
  ["denied", analytics, { ...short, siteUrl: "sc-domain:outside.example" }, 0],
  ["overview90", overview, { siteUrl, startDate: "2026-01-01", endDate: "2026-03-31", includeComparison: true }, 3],
  ["totals", overview, { ...day("2026-08-01"), includeTimeline: false }, 1],
  ["noObservations", overview, day("2026-08-02"), 2],
  ["invalid", overview, { ...day("2026-08-01"), endDate: "2026-07-01" }, 0],
];

export function runOffline(cwd, callback) {
  const server = fileURLToPath(new URL("./baseline-server.mjs", import.meta.url));
  const run = createMcpClientRunner({
    makeTransport: opts => new StdioClientTransport({ ...opts, cwd, args: [server] }),
  });
  const env = { GSC_SITE_URLS: siteUrl, GSC_UPDATE_CHECK: "0", GSC_ACCESS_MODE: "readonly", GSC_TELEMETRY: "0" };
  return run({ name: "offline-compact", env }, callback);
}

// Ignore only the per-call identifiers and clock values. Keep their presence,
// the order of fields and all provider dates, coverage and warning details.
function stable(value) {
  const copy = structuredClone(value);
  const { meta } = copy;
  for (const key of ["requestId", "datasetId", "datasetExpiresAt"]) {
    if (key in meta) meta[key] = "<generated>";
  }
  for (const source of [meta.provenance, ...(meta.sources ?? [])]) {
    for (const key of ["fetchedAt", "servedAt"]) {
      if (typeof source[key] === "string") source[key] = "<clock>";
    }
  }
  return JSON.stringify(copy);
}

export async function collect(client, options, compact) {
  const results = {};
  for (const [label, name, input, attempts] of cases) {
    const args = compact === undefined ? input : { ...input, compact };
    const result = await client.callTool({ name, arguments: args }, undefined, options);
    assert.ok(!result.isError, label + ": " + result.content[0].text.slice(0, 160));
    assert.equal(result.structuredContent, undefined);
    assert.equal(result.content.length, 1);
    const text = result.content[0].text;
    const value = JSON.parse(text);
    assert.equal(value.status, attempts ? "ok" : "error", label + " " + JSON.stringify(value.error));
    assert.equal(value.meta.googleDataAttempts, attempts, label);
    assert.equal(text, JSON.stringify(value, null, compact ? 0 : 2), label);
    results[label] = result;
  }
  return results;
}

export function compareResults(expected, actual) {
  for (const [label] of cases) {
    const normalize = result => stable(JSON.parse(result.content[0].text));
    assert.equal(normalize(expected[label]), normalize(actual[label]), label);
  }
}

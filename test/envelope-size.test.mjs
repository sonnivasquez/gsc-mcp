import assert from "node:assert/strict";
import test from "node:test";

const { ok } = await import("../dist/gsc/envelope.js");

const bytes = (v) => Buffer.byteLength(JSON.stringify(v), "utf8");

test("large comparisons keep all three blocks navigable without changing the default export columns", async () => {
  const tools = await import("../dist/gsc/tools.js");
  const { DatasetStore } = await import("../dist/gsc/datasets.js");
  const input = {
    siteUrl: "sc-domain:example.com", startDate: "2026-08-01", endDate: "2026-08-28",
    dimension: "query", resultLimit: 200,
  };
  const rows = (block, clicks) => Array.from({ length: 120 }, (_, i) => ({
    keys: [block + "-" + i + "漢".repeat(100)], clicks, impressions: 100, ctr: clicks / 100, position: 10,
  }));
  let calls = 0;
  const deps = {
    provider: { getAccessToken: async () => "fake" }, store: new DatasetStore(), profileAlias: "test",
    fetchImpl: async (_url, init) => {
      calls++;
      const current = JSON.parse(init.body).startDate === input.startDate;
      return Response.json({ rows: [...rows("shared", current ? 6 : 8), ...rows(current ? "new" : "old", 5)] });
    },
  };
  const comparison = await tools.gscComparePeriods(input, deps);
  assert.equal(comparison.status, "ok");
  assert.ok(bytes(comparison) <= 49152, `comparison used ${bytes(comparison)} bytes`);
  const data = comparison.data;
  assert.equal(comparison.meta.coverage.returnedRows,
    data.compared.length + data.notObservedInCurrent.length + data.notObservedInBaseline.length);
  assert.equal(comparison.meta.coverage.truncatedByProduct, true);
  assert.deepEqual(comparison.meta.coverage.stoppedBecause, ["responseSize"]);
  assert.equal(data.comparedTotal, 120);
  assert.equal(data.notObservedInBaselineTotal, 120);
  assert.equal(data.notObservedInCurrentTotal, 120);
  const datasetId = comparison.meta.datasetId;
  const defaults = await tools.gscGetDataset({ datasetId }, deps);
  assert.deepEqual(defaults.data.columns, ["query", "observation", "deltaClicks", "deltaClicksPct", "deltaCtrPp", "deltaPosition"]);
  const details = await tools.gscGetDataset({ datasetId, columns: ["currentClicks", "baselineClicks", "positionImprovement"] }, deps);
  assert.equal(details.data.totalRows, 120);
  assert.deepEqual(details.data.rows[0], { currentClicks: 6, baselineClicks: 8, positionImprovement: 0 });
  const missing = await tools.gscGetDataset({ datasetId: data.notObservedDatasetId }, deps);
  assert.equal(missing.data.totalRows, 240);
  assert.equal(calls, 2);
});

test("unshrinkable CJK envelope warns despite UTF-16 length fitting", () => {
  const r = ok({ text: "漢".repeat(20000) }, { source: "local_status", fetchedAt: null });
  assert.ok(bytes(r) > 49152, `expected oversize envelope, got ${bytes(r)}`);
  assert.ok(r.meta.warnings.some((w) => w.code === "SIZE_TRIMMED"));
  assert.equal(r.data.text, "漢".repeat(20000));
});

test("same count of ASCII characters does not warn", () => {
  const r = ok({ text: "x".repeat(20000) }, { source: "local_status", fetchedAt: null });
  assert.ok(!r.meta.warnings.some((w) => w.code === "SIZE_TRIMMED"));
  assert.equal(r.data.text, "x".repeat(20000));
});

test("metadata-heavy envelope warns even when data alone fits", () => {
  const r = ok({ text: "x".repeat(40000) }, { source: "local_status", fetchedAt: null }, {
    warnings: [{ code: "NOTE", message: "m", details: { pad: "y".repeat(12000) } }],
  });
  assert.ok(bytes(r) > 49152);
  assert.ok(r.meta.warnings.some((w) => w.code === "SIZE_TRIMMED"));
  assert.ok(r.meta.warnings.some((w) => w.code === "NOTE"));
});

test("shrinkable unicode rows fit with truthful coverage and recoverable dataset", async () => {
  const tools = await import("../dist/gsc/tools.js");
  const { DatasetStore } = await import("../dist/gsc/datasets.js");
  const wide = Array.from({ length: 200 }, (_, i) => ({
    keys: [`漢字クエリ-${i}-` + "あ".repeat(120)],
    clicks: (i + 1) * 3,
    impressions: (i + 1) * 50,
    ctr: 0.06,
    position: 5 + (i % 10),
  }));
  const fetchImpl = async () => new Response(JSON.stringify({ rows: wide }), { status: 200 });
  const store = new DatasetStore();
  const env = await tools.gscSearchAnalytics(
    {
      siteUrl: "sc-domain:example.com", startDate: "2026-08-01", endDate: "2026-08-28",
      dimensions: ["query"], resultLimit: 200,
    },
    { provider: { getAccessToken: async () => "tok" }, fetchImpl, store, profileAlias: "test" }
  );
  assert.equal(env.status, "ok");
  assert.match(env.meta.datasetExpiresAt, /^\d{4}-/);
  assert.ok(Buffer.byteLength(JSON.stringify(env), "utf8") <= 49152);
  assert.equal(env.meta.coverage.returnedRows, env.data.rows.length);
  assert.equal(env.meta.coverage.truncatedByProduct, true);
  const warn = env.meta.warnings.find((w) => w.code === "SOURCE_NOT_EXHAUSTIVE");
  assert.equal(warn.details.returnedRows, env.data.rows.length);
  const recovered = [];
  let cursor;
  do {
    const page = await tools.gscGetDataset({ datasetId: env.meta.datasetId, limit: 200, cursor }, { store, profileAlias: "test" });
    assert.equal(page.data.totalRows, 200);
    assert.ok(bytes(page) <= 49152);
    assert.equal(page.meta.coverage.returnedRows, page.data.rows.length);
    assert.equal(page.meta.datasetExpiresAt, env.meta.datasetExpiresAt);
    assert.equal(page.meta.googleDataAttempts, 0);
    recovered.push(...page.data.rows.map(row => row.query));
    assert.ok(recovered.length <= 200);
    cursor = page.data.nextCursor;
  } while (cursor);
  assert.deepEqual(recovered, wide.map(row => row.keys[0]).reverse());
});

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const tools = await import("../dist/gsc/tools.js");
const { DatasetStore } = await import("../dist/gsc/datasets.js");
const { RequestBudget } = await import("../dist/gsc/budget.js");

const SITE = "sc-domain:example.com";
const provider = {
  describe: () => ({ mode: "oauth", scopeTier: "readonly" }),
  getAccessToken: async () => "tok",
};

function router(routes) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    const key = `${(body.dimensions ?? []).join(",")}|${body.startDate}|${body.type ?? "web"}`;
    const hit = routes[key] ?? routes[(body.dimensions ?? []).join(",")];
    if (!hit) throw new Error(`unexpected query ${key}`);
    return new Response(JSON.stringify({ rows: hit }), { status: 200 });
  };
}

const rows = {
  "|2026-08-01|web": [{ keys: [], clicks: 1000, impressions: 10000, ctr: 0.1, position: 7 }],
  "page|2026-08-01|web": [{ keys: ["/page"], clicks: 100, impressions: 1000, ctr: 0.1, position: 5 }],
  "page|2026-07-04|web": [{ keys: ["/page"], clicks: 80, impressions: 900, ctr: 0.08, position: 6 }],
  "query|2026-08-01|web": [{ keys: ["web-query"], clicks: 60, impressions: 600, ctr: 0.1, position: 9 }],
  "query|2026-08-01|image": [{ keys: ["image-query"], clicks: 1, impressions: 500, ctr: 0.002, position: 9 }],
};

test("gscGenerateReport reports real attempts and aggregated sources", async () => {
  const fetchImpl = router(rows);
  const budget = new RequestBudget();
  const env = await tools.gscGenerateReport(
    { siteUrl: SITE, startDate: "2026-08-01", endDate: "2026-08-28", save: false },
    { provider, fetchImpl, budget, store: new DatasetStore(), profileAlias: "test" }
  );
  assert.equal(env.status, "ok");
  assert.equal(env.meta.provenance.source, "local_dataset");
  assert.ok(env.meta.googleDataAttempts > 0);
  assert.equal(env.meta.googleDataAttempts, budget.attemptsUsed);
  assert.ok(Array.isArray(env.meta.sources) && env.meta.sources.length > 0);
  assert.ok(env.meta.sources.some((s) => s.source === "google_search_console"));
  for (const s of env.meta.sources) {
    assert.ok(!("servedAt" in s));
  }
});

test("gscGenerateReport with limitations-only makes no Google attempts", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response(JSON.stringify({ rows: [] }), { status: 200 });
  };
  const budget = new RequestBudget();
  const env = await tools.gscGenerateReport(
    { siteUrl: SITE, sections: ["limitations"], startDate: "2026-08-01", endDate: "2026-08-28", save: false },
    { provider, fetchImpl, budget, store: new DatasetStore(), profileAlias: "test" }
  );
  assert.equal(env.status, "ok");
  assert.equal(env.meta.googleDataAttempts, 0);
  assert.equal(budget.attemptsUsed, 0);
  assert.equal(calls, 0);
  assert.deepEqual(env.meta.sources ?? [], []);
});

const period = { startDate: "2026-08-01", endDate: "2026-08-28" };
const denied = async () => Response.json({ error: { message: "private diagnostic" } }, { status: 403 });

test("complete failure is distinguished from empty results in composed tools", async () => {
  for (const [run, input, count] of [
    [tools.gscGenerateReport, { siteUrl: SITE, sections: ["summary", "images", "limitations"] }, 2],
    [tools.gscContentRecommendations, { siteUrl: SITE, categories: ["create", "update"] }, 2],
    [tools.gscInspectUrls, { siteUrl: SITE, urls: ["https://example.com/p"] }, 1],
    [tools.gscMultiSiteOverview, { sites: [SITE] }, 1],
  ]) {
    const env = await run({ ...input, ...period }, { provider, fetchImpl: denied });
    assert.equal(env.status, "error", run.name);
    assert.equal(env.error.code, "PROPERTY_PERMISSION_DENIED");
    assert.equal(env.meta.googleDataAttempts, count);
    assert.doesNotMatch(JSON.stringify(env), /private diagnostic/);
  }
});

test("reports cover every selected property once, under a shared budget and original filters", async () => {
  const sites = [SITE, "https://example.org/"];
  const calls = [];
  const filters = [{ dimension: "country", operator: "equals", expression: "per" }];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Response.json({ rows: rows["|2026-08-01|web"] });
  };
  const input = { sites: [...sites, SITE], ...period, filters, sections: ["summary"] };
  const env = await tools.gscGenerateReport(input, { provider, fetchImpl, allowlist: sites });
  assert.equal(env.status, "ok");
  assert.equal(calls.length, 2);
  assert.equal(env.meta.googleDataAttempts, 2);
  for (const [i, site] of sites.entries()) {
    assert.ok(calls[i].url.includes(encodeURIComponent(site)));
    assert.deepEqual(calls[i].body.dimensionFilterGroups[0].filters, filters);
    assert.ok(env.data.content.includes(site));
  }
  calls.length = 0;
  const rejected = await tools.gscGenerateReport(input, { provider, fetchImpl, allowlist: [SITE] });
  assert.equal(rejected.error.code, "PROPERTY_NOT_ALLOWED");
  assert.equal(calls.length, 0);
});

test("period mismatch and missing aggregate observations survive composed calls", async () => {
  const input = {
    siteUrl: SITE, startDate: "2026-08-01", endDate: "2026-08-07",
    baseline: { startDate: "2026-07-01", endDate: "2026-07-30" },
  };
  const fetchImpl = async (_, init) => {
    const q = JSON.parse(init.body);
    if (q.startDate === input.startDate) return Response.json({});
    return Response.json({ rows: [{ keys: q.dimensions.length ? ["/a"] : [],
      clicks: 120, impressions: 1200, ctr: 0.1, position: 6 }] });
  };
  const deps = { provider, fetchImpl };
  const multi = await tools.gscMultiSiteOverview({ ...input, sites: [SITE, SITE], includeComparison: true }, deps);
  const missing = multi.meta.warnings.filter(w => w.code === "NO_OBSERVATIONS");
  assert.equal(multi.data.sites[0].data.comparison.deltaClicksPct, null);
  assert.equal(multi.data.sites[0].data.comparison.changeObserved, false);
  const totals = await tools.gscComparePeriods({ ...input, dimension: "none" }, deps);
  assert.equal(totals.data.changeObserved, false);
  assert.equal(totals.data.deltaClicksPct, null);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].details.siteUrl, SITE);
  assert.deepEqual(missing[0].details.missingPeriods, ["current"]);
  assert.equal(multi.meta.googleDataAttempts, 2);
  const report = await tools.gscGenerateReport({ ...input, sections: ["alerts", "movers"] }, deps);
  const alerts = await tools.gscCheckAlerts(input, deps);
  for (const env of [multi, report, alerts]) {
    assert.ok(env.meta.warnings.some(w => w.code === "PERIOD_NOTE"));
  }
  assert.match(report.data.content, /daily rates/);
});

test("a large site list stays bounded and the Markdown identifies omissions", async () => {
  const sites = Array.from({ length: 8 }, (_, i) => `sc-domain:site-${i}.example`);
  let calls = 0;
  const result = await tools.gscGenerateReport({ ...period, sites, sections: ["summary"] }, {
    provider, allowlist: sites, fetchImpl: async () => { calls++; return Response.json({}); },
  });
  assert.equal(calls, 5);
  assert.equal(result.status, "partial");
  assert.match(result.data.content, /3 additional properties/);
  assert.equal(result.meta.warnings.find(w => w.code === "PARTIAL").details.omittedSites, 3);
});

async function withReportDirectory(run) {
  const dir = mkdtempSync(join(tmpdir(), "gsc-report-audit-"));
  const prev = { GSC_DATA_DIR: process.env.GSC_DATA_DIR, GSC_EXPORTS: process.env.GSC_EXPORTS };
  try {
    process.env.GSC_DATA_DIR = dir;
    process.env.GSC_EXPORTS = "1";
    await run(dir);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a long report is recoverable in full without more Google calls or splitting Unicode characters", async () => {
  const sites = Array.from({ length: 5 }, (_, i) => `sc-domain:site-${i}.example`);
  const input = { ...period, sites, sections: ["movers", "alerts", "limitations"] };
  let calls = 0;
  const deps = {
    provider, profileAlias: "report", store: new DatasetStore(), allowlist: sites,
    fetchImpl: async (_url, init) => {
      calls++;
      const current = JSON.parse(init.body).startDate === period.startDate;
      return Response.json({ rows: Array.from({ length: 5 }, (_, i) => ({
        keys: ["https://example.com/item-" + i + "/" + "📰".repeat(390)],
        clicks: current ? 2 : 500, impressions: 1000, ctr: current ? 0.002 : 0.5, position: 9,
      })) });
    },
  };
  await withReportDirectory(async dir => {
    for (const save of [false, true]) {
      const response = await tools.gscGenerateReport({ ...input, save }, deps);
      assert.equal(response.status, "ok");
      const size = Buffer.byteLength(JSON.stringify(response));
      assert.ok(size <= 49152, `Report used ${size} bytes`);
      assert.match(response.data.content, /gsc_get_dataset/);
      assert.equal(response.data.contentTruncated, true);
      assert.ok(response.meta.warnings.some(w => w.code === "SIZE_TRIMMED"));
      const { datasetId, datasetExpiresAt } = response.meta;
      assert.ok(datasetId && datasetExpiresAt);
      const wrong = await tools.gscGetDataset({ datasetId }, { ...deps, profileAlias: "other" });
      assert.equal(wrong.error.code, "DATASET_NOT_FOUND");
      const chunks = [];
      let cursor;
      do {
        const page = await tools.gscGetDataset({ datasetId, cursor, limit: 200 }, deps);
        assert.equal(page.status, "ok");
        assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 49152);
        assert.equal(page.meta.googleDataAttempts, 0);
        for (const row of page.data.rows) {
          assert.equal(row.part, chunks.length + 1);
          assert.ok(row.markdown.isWellFormed());
          chunks.push(row.markdown);
        }
        cursor = page.data.nextCursor;
      } while (cursor);
      const full = chunks.join("");
      assert.ok(Buffer.byteLength(full) > 49152);
      for (const site of sites) assert.ok(full.includes(site));
      if (save) assert.equal(full, readFileSync(response.data.savedTo, "utf8"));
      else assert.equal(existsSync(join(dir, "exports")), false);
      assert.equal(calls, save ? 20 : 10);
    }
  });
});

test("a failed report does not write a file and a saved report matches the returned markdown", async () => {
  const input = { ...period, siteUrl: SITE, save: true, sections: ["summary"] };
  await withReportDirectory(async dir => {
    const failed = await tools.gscGenerateReport(input, { provider, fetchImpl: denied });
    assert.equal(failed.status, "error");
    assert.equal(existsSync(join(dir, "exports")), false);
    const saved = await tools.gscGenerateReport(input, { provider, fetchImpl: router(rows) });
    assert.equal(readFileSync(saved.data.savedTo, "utf8"), saved.data.content);
    assert.equal(saved.data.contentTruncated, undefined);
    assert.equal(saved.meta.datasetId, undefined);
  });
});

test("reports label missing or failed sections and preserve successful evidence", async () => {
  const fetchImpl = async (_, init) => JSON.parse(init.body).type === "image" ? denied() : Response.json({});
  const env = await tools.gscGenerateReport({ ...period, siteUrl: SITE, sections: ["summary", "images"] }, { provider, fetchImpl });
  assert.equal(env.status, "partial");
  assert.match(env.data.content, /No observations/);
  assert.match(env.data.content, /Images unavailable/);
  assert.equal(env.meta.incomplete, true);
  assert.ok(env.meta.warnings.some((w) => w.code === "SECTION_UNAVAILABLE"));
  assert.equal(env.meta.googleDataAttempts, 2);
});

test("a denied property yields a partial report with the successful summary intact", async () => {
  const sites = [SITE, "sc-domain:second.example"];
  const result = await tools.gscGenerateReport({ ...period, sites, sections: ["summary"] }, {
    provider, allowlist: sites,
    fetchImpl: async (url, init) => String(url).includes("second.example") ? denied() : router(rows)(url, init),
  });
  assert.equal(result.status, "partial");
  assert.equal(result.meta.incomplete, true);
  assert.equal(result.meta.googleDataAttempts, 2);
  assert.match(result.data.content, /Clicks 1000, impressions 10000/);
  assert.match(result.data.content, /Summary unavailable/);
  assert.ok(result.meta.warnings.some(w => w.code === "SECTION_UNAVAILABLE" && w.message.includes(sites[1])));
});

test("recommendations mark a failed category as partial while retaining usable evidence", async () => {
  const result = await tools.gscContentRecommendations({
    ...period, siteUrl: SITE, categories: ["update", "consolidate"],
  }, {
    provider, fetchImpl: async (url, init) => JSON.parse(init.body).dimensions.length > 1
      ? denied() : router(rows)(url, init),
  });
  assert.equal(result.status, "partial");
  assert.equal(result.meta.incomplete, true);
  assert.ok(result.meta.warnings.some(w => w.code === "CATEGORY_UNAVAILABLE"));
  assert.ok(result.data.recommendations.some(r => r.actionCandidate === "update"));
});

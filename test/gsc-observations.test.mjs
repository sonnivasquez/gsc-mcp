import assert from "node:assert/strict";
import test from "node:test";
import * as tools from "../dist/gsc/tools.js";
import { DatasetStore } from "../dist/gsc/datasets.js";
import { RequestBudget } from "../dist/gsc/budget.js";
import { ctrBenchmark, declining } from "../dist/gsc/opportunities.js";
import { comparePeriods } from "../dist/gsc/compare.js";
import { detectCannibalization } from "../dist/gsc/cannibalization.js";

const range = { siteUrl: "sc-domain:example.com", startDate: "2026-08-01", endDate: "2026-08-28" };
const row = (key, clicks = 5, position = 25) => ({
  keys: key === null ? [] : [key], clicks, impressions: 1000, ctr: clicks / 1000, position,
});
function fixture(rows, maxAttempts = 12) {
  const calls = [];
  const deps = {
    provider: { getAccessToken: async () => "fake" },
    profileAlias: "test", store: new DatasetStore(), budget: new RequestBudget(maxAttempts),
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      const result = await rows(body, url);
      return result instanceof Response ? result : Response.json({ rows: result.slice(0, body.rowLimit) });
    },
  };
  return { calls, deps };
}

test("a missing observation cannot verify zero or a change from an absent baseline", async () => {
  const { deps } = fixture(() => []);
  const empty = await tools.gscVerifyClaim({ ...range, metric: "clicks", value: 0 }, deps);
  assert.equal(empty.data.verification.verdict, "unverifiable");
  assert.equal(empty.meta.googleDataAttempts, 1);
  const some = fixture((q) => q.startDate === range.startDate ? [row(null, 15)] : []);
  const delta = await tools.gscVerifyClaim({ ...range, metric: "deltaClicks", value: 15, compareWithBaseline: true }, some.deps);
  assert.equal(delta.data.verification.verdict, "unverifiable");
  assert.equal(delta.meta.googleDataAttempts, 2);
  const actualZero = await tools.gscVerifyClaim({ ...range, metric: "clicks", value: 0 }, fixture(() => [row(null, 0)]).deps);
  assert.equal(actualZero.data.verification.verdict, "verified");
});

test("a rebound from zero is not a sustained decline", () => {
  const actual = declining([[row("x", 20)], [row("x", 0)], [row("x", 100)]]);
  assert.deepEqual(actual.candidates, []);
});

test("a zero threshold still needs an observed decline", async () => {
  const flat = [row("flat", 100, null)];
  assert.deepEqual(declining([flat, flat, flat], { minDeclinePct: 0 }).candidates, []);
  const alerts = await tools.gscCheckAlerts({
    ...range, searchType: "discover", minClickLoss: 0, ctrDropPpMin: 0, positionWorseByMin: 0,
  }, fixture(() => flat).deps);
  assert.deepEqual(alerts.data.alerts, []);
});

test("drops cite only observed changes and unknown positions sort last in either direction", async () => {
  const current = [row("unknown", 80, null), row("known", 100, 6)];
  const prior = [row("unknown", 100, null), row("known", 100, 8)];
  const drops = await tools.gscAnalyzeTrafficDrop({ ...range, searchType: "discover" },
    fixture(q => q.startDate === range.startDate ? current : prior).deps);
  assert.doesNotMatch(drops.data.drops[0].observedSignals.join(" "), /impressions fell|stable rank/);
  assert.match(drops.data.drops[0].observedSignals.join(" "), /CTR/);
  for (const direction of ["asc", "desc"]) {
    assert.deepEqual(comparePeriods(current, prior, "positionImprovement", direction).compared.map(r => r.key),
      ["known", "unknown"]);
  }
});

test("an impression share below the threshold cannot qualify through rounding", () => {
  const page = (key, impressions) => ({ ...row(null), keys: ["topic", key], impressions });
  assert.deepEqual(detectCannibalization([page("a", 804), page("b", 196)], { minSharePct: 20 }), []);
  assert.deepEqual(detectCannibalization([page("a", 500), page("a", 500)]), []);
});

test("invalid dimensional rows stop before a follow-up query while aggregate keys may be absent", async () => {
  for (const keys of [[], [""], undefined]) {
    const { deps, calls } = fixture(() => [{ ...row(null), keys }]);
    const result = await tools.gscContentCandidates(range, deps);
    assert.equal(result.error?.code, "UPSTREAM_SCHEMA_CHANGED");
    assert.equal(calls.length, 1);
    const totals = await tools.gscPerformanceOverview({ ...range, includeTimeline: false }, deps);
    assert.equal(totals.status, "ok");
  }
});

test("Search Analytics exposes Google's aggregation without changing the old display value", async () => {
  const { deps } = fixture(() => Response.json({ responseAggregationType: "byPage", rows: [row("/p")] }));
  const result = await tools.gscSearchAnalytics({ ...range, dimensions: ["page"] }, deps);
  assert.equal(result.data.responseAggregationType, "by_row");
  assert.equal(result.meta.provenance.responseAggregationType, "byPage");
});

test("observed CTR benchmarks use the median of the matching fractional-position bucket", () => {
  const result = ctrBenchmark([row("below", 10, 4.5), row("above", 90, 4.8), row("next", 1, 5.3)]);
  assert.deepEqual(result.candidates.map((x) => x.key), ["below"]);
  assert.match(result.candidates[0].reason, /5\.00%/);
  const tail = ctrBenchmark([row("low", 10, 18), row("high", 50, 28)]);
  assert.equal(tail.candidates[0].key, "low");
});

test("tools reject invalid limits, filters, thresholds and query options before Google", async () => {
  const { calls, deps } = fixture(() => []);
  for (const [run, inputs] of [
    [tools.gscSearchAnalytics, { dimensions: ["page", "page"] }],
    [tools.gscSearchAnalytics, { dimensions: ["page"], scope: "generativeAi", filters: {} }],
    [tools.gscSearchAnalytics, { dimensions: ["page"], filters: [{ dimension: "page", operator: "bad", expression: "a" }] }],
    [tools.gscContentCandidates, { resultLimit: -1 }],
    [tools.gscDetectCannibalization, { resultLimit: 201 }],
    [tools.gscContentDecay, { dataState: "bad" }],
    [tools.gscFindOpportunities, { kind: "low_ctr", searchType: "bad" }],
    [tools.gscFindOpportunities, { kind: "low_ctr", targetCtr: 2 }],
    [tools.gscFindOpportunities, { kind: "striking_distance", minPosition: 25, maxPosition: 10 }],
    [tools.gscFindOpportunities, { kind: "ctr_benchmark", benchmarkCurve: [{ maxPosition: 2, expectedCtr: 15 }] }],
    [tools.gscDetectCannibalization, { minSharePct: 101 }],
    [tools.gscDetectCannibalization, { minPages: 1 }],
    [tools.gscContentDecay, { minDeclinePct: -1 }],
    [tools.gscContentCandidates, { minImpressions: -1 }],
    [tools.gscCheckAlerts, { positionWorseByMin: -1 }],
    [tools.gscAnalyzeTrafficDrop, { minAbsLoss: -1 }],
    [tools.gscVerifyClaim, { metric: "clicks", value: 0, toleranceAbs: -1 }],
    [tools.gscCheckAlerts, { resultLimit: 1.5 }],
    [tools.gscCompareWebImage, { resultLimit: 0 }],
  ]) {
    const env = await run({ ...range, ...inputs }, deps);
    assert.equal(env.error?.code, "INVALID_ARGUMENT", run.name);
  }
  assert.equal(calls.length, 0);
});

test("truncated source windows are disclosed in every dependent analysis", async () => {
  for (const [run, input] of [
    [tools.gscComparePeriods, { dimension: "query" }],
    [tools.gscPerformanceOverview, {}],
    [tools.gscFindOpportunities, { kind: "striking_distance" }],
    [tools.gscFindOpportunities, { kind: "declining" }],
    [tools.gscContentDecay, {}],
    [tools.gscCompareWebImage, {}],
    [tools.gscAnalyzeTrafficDrop, {}],
    [tools.gscCheckAlerts, {}],
    [tools.gscDetectCannibalization, {}],
    [tools.gscAnalyzeSegments, { segments: [{ id: "s", label: "Label" }] }],
  ]) {
    const { deps } = fixture((q) => q.dimensions.length
      ? ["x", "y", "z"].map(key => ({ ...row(key), keys: q.dimensions.map(() => key) })) : [row(null)]);
    const env = await run({ ...range, ...input, maxFetchRows: 2 }, deps);
    assert.equal(env.status, "ok", run.name);
    assert.equal(env.meta.coverage?.apiPaginationComplete, false, run.name);
    assert.equal(env.meta.coverage.truncatedByProduct, true);
    assert.ok(env.meta.coverage.stoppedBecause.includes("maxFetchRows"));
  }
});

test("overview and comparisons distinguish empty windows from observed zero totals", async () => {
  const empty = await tools.gscPerformanceOverview({ ...range, includeComparison: true }, fixture(() => []).deps);
  assert.equal(empty.meta.coverage.fetchedRows, 0);
  assert.ok(empty.meta.warnings.some((w) => w.code === "NO_OBSERVATIONS"));
  const comparison = await tools.gscComparePeriods({ ...range, dimension: "none" }, fixture(() => []).deps);
  assert.ok(comparison.meta.warnings.some((w) => w.code === "NO_OBSERVATIONS"));
  const dropped = await tools.gscAnalyzeTrafficDrop({ ...range, dimension: "query" },
    fixture((q) => q.startDate === range.startDate ? [] : [row("old", 45)]).deps);
  assert.equal(dropped.data.vanished[0].observation, "not_observed_in_current");
  assert.match(dropped.data.vanished[0].observedSignals[0], /query/);
  assert.ok(dropped.meta.warnings.some((w) => w.code === "NOT_OBSERVED"));
});

test("comparison reports a limited block even when no keys match", async () => {
  const { deps } = fixture((q) => q.startDate === range.startDate ? [] : [row("a"), row("b")]);
  const comparison = await tools.gscComparePeriods({ ...range, dimension: "query", resultLimit: 1 }, deps);
  assert.equal(comparison.meta.coverage.apiPaginationComplete, true);
  assert.equal(comparison.meta.coverage.truncatedByProduct, true);
  assert.deepEqual(comparison.meta.coverage.stoppedBecause, ["resultLimit"]);
  const matched = await tools.gscGetDataset({ datasetId: comparison.meta.datasetId }, deps);
  assert.equal(matched.data.totalRows, 0);
  const absent = await tools.gscGetDataset({ datasetId: comparison.data.notObservedDatasetId }, deps);
  assert.equal(absent.data.totalRows, 2);
  assert.deepEqual(absent.data.rows.map(r => r.query), ["a", "b"]);
  assert.ok(absent.data.rows.every(r => r.observation === "not_observed_in_current"));
});

test("page expansion preserves filters, row limits and useful results at budget exhaustion", async () => {
  const filters = [{ dimension: "country", operator: "equals", expression: "per" }];
  const serve = (q) => q.dimensions[0] === "query" ? [row("one"), row("two"), row("three")] : [row("/p")];
  const first = fixture(serve);
  const input = { ...range, filters, resultLimit: 1, maxExpand: 20, maxFetchRows: 4 };
  const result = await tools.gscContentCandidates(input, first.deps);
  assert.equal(result.data.candidatesTotal, 3);
  assert.equal(result.data.candidates.length, 1);
  assert.equal(first.calls.length, 2);
  assert.equal(first.calls[1].rowLimit, 5);
  assert.deepEqual(first.calls[1].dimensionFilterGroups[0].filters, [
    ...filters, { dimension: "query", operator: "equals", expression: "one" },
  ]);
  const second = fixture(serve, 2);
  const partial = await tools.gscContentCandidates({ ...input, resultLimit: 3 }, second.deps);
  assert.equal(partial.status, "partial");
  assert.equal(partial.data.candidates.length, 1);
  assert.equal(partial.meta.googleDataAttempts, 2);
  assert.equal(second.calls.length, 2);
});

function expansionFixture(maxAttempts, denyFirst = false, status = 403) {
  return fixture(q => {
    if (q.dimensions[0] === "query") return [row("first"), row("second"), row("third")];
    const query = q.dimensionFilterGroups[0].filters[0].expression;
    if (denyFirst || query === "second") return Response.json({ error: "private detail" }, { status });
    return [row("/" + query)];
  }, maxAttempts);
}

for (const [reason, code, budget, attempts] of [
  ["expansionFailed", "PROPERTY_PERMISSION_DENIED", 12, 3],
  ["requestBudget", "REQUEST_BUDGET_EXCEEDED", 2, 2],
]) {
  test("create retains recommendations and their evidence after " + reason, async () => {
    const { deps, calls } = expansionFixture(budget);
    const result = await tools.gscContentRecommendations({ ...range, categories: ["create"] }, deps);
    assert.equal(result.status, "partial");
    assert.equal(result.meta.incomplete, true);
    assert.equal(result.meta.googleDataAttempts, attempts);
    assert.equal(calls.length, attempts);
    const warning = result.meta.warnings.find(w => w.code === "PARTIAL");
    assert.match(warning.message, /create/);
    assert.deepEqual(warning.details, { code, completed: 1, selected: 3 });
    assert.doesNotMatch(JSON.stringify(result), /private detail/);
    assert.deepEqual(result.data.recommendations.map(r => r.entity), ["first"]);
    const datasetId = result.data.recommendations[0].evidence[0];
    const evidence = await tools.gscGetDataset({ datasetId }, deps);
    assert.deepEqual(evidence.data.rows, [{ query: "first", impressions: 1000 }]);
  });

  test("candidate coverage distinguishes " + reason + " from other limits", async () => {
    const { deps } = expansionFixture(budget);
    const result = await tools.gscContentCandidates(range, deps);
    assert.equal(result.status, "partial");
    assert.equal(result.meta.incomplete, true);
    assert.equal(result.data.candidatesTotal, 3);
    assert.deepEqual(result.data.candidates.map(c => c.observedPages), [["/first"]]);
    assert.deepEqual(result.meta.coverage.stoppedBecause, [reason]);
    assert.equal(result.meta.coverage.fetchedRows, 4);
    assert.equal(result.meta.coverage.returnedRows, 1);
  });
}

test("a rejected session after an expansion still requires authentication", async () => {
  const { deps, calls } = expansionFixture(12, false, 401);
  const result = await tools.gscContentRecommendations({ ...range, categories: ["create"] }, deps);
  assert.equal(result.status, "error");
  assert.equal(result.error.code, "AUTH_EXPIRED");
  assert.equal(result.data, null);
  assert.equal(calls.length, 3);
});

test("a failure before any expansion succeeds remains an error", async () => {
  const { deps, calls } = expansionFixture(12, true);
  const result = await tools.gscContentRecommendations({ ...range, categories: ["create"] }, deps);
  assert.equal(result.status, "error");
  assert.equal(result.error.code, "PROPERTY_PERMISSION_DENIED");
  assert.equal(result.data, null);
  assert.equal(calls.length, 2);
});

test("Discover and Google News keep valid data without synthesizing a ranking", async () => {
  for (const searchType of ["discover", "googleNews"]) {
    const results = fixture(({ dimensions }) => [{
      keys: dimensions.length ? ["/page"] : [], clicks: 12, impressions: 300, ctr: 0.04,
    }]);
    const input = { ...range, searchType, dimensions: ["page"] };
    const query = await tools.gscSearchAnalytics(input, results.deps);
    assert.equal(query.status, "ok", searchType);
    assert.ok(!("position" in query.data.rows[0]));
    assert.equal(query.data.rows[0].clicks, 12);
    const page = await tools.gscGetDataset({ datasetId: query.meta.datasetId }, results.deps);
    assert.ok(!("position" in page.data.rows[0]));
    const overview = await tools.gscPerformanceOverview({ ...input, includeComparison: true }, results.deps);
    assert.equal(overview.data.totals.position, null);
    assert.equal(overview.data.comparison.baselineTotals.position, null);
    const compared = await tools.gscComparePeriods({ ...input, dimension: "page" }, results.deps);
    assert.equal(compared.data.compared[0].positionImprovement, null);
    assert.equal(compared.data.compared[0].deltaPosition, null);
    const claim = await tools.gscVerifyClaim({ ...input, metric: "position", value: 0 }, results.deps);
    assert.equal(claim.data.verification.verdict, "unverifiable");
  }
});

test("the generative AI scope is opt-in and does not alter ordinary web queries", async () => {
  const results = fixture(() => [{ keys: ["/page"], clicks: 12, impressions: 300, ctr: 0.04 }]);
  const input = { ...range, dimensions: ["page"], scope: "generativeAi" };
  for (const searchType of ["web", "discover", "webMultimodal"]) {
    const env = await tools.gscSearchAnalytics({ ...input, searchType }, results.deps);
    assert.equal(env.status, "ok");
    assert.equal(env.meta.provenance.scope, "generativeAi");
    assert.ok(!("position" in env.data.rows[0]));
    assert.equal(results.calls.at(-1).scope, "generativeAi");
    assert.equal(results.calls.at(-1).type, searchType);
  }
  for (const override of [{ searchType: "image" }, { scope: "invalid" }, { dimensions: ["query"] }]) {
    const invalid = await tools.gscSearchAnalytics({ ...input, ...override }, results.deps);
    assert.equal(invalid.error.code, "INVALID_ARGUMENT");
  }
  assert.equal(results.calls.length, 3);
  const web = await tools.gscSearchAnalytics({ ...range, dimensions: ["page"] }, results.deps);
  assert.equal(web.error.code, "UPSTREAM_SCHEMA_CHANGED");
  assert.ok(!("scope" in results.calls.at(-1)));
});

test("timeline keeps source truncation even if the second page never reaches the candidate detector", async () => {
  const { deps, calls } = fixture(() => ["a", "b"].map(page => ({ ...row(null), keys: ["topic", page] })));
  const env = await tools.gscDetectCannibalization({ ...range, includeTimeline: true, maxFetchRows: 1 }, deps);
  assert.equal(calls.length, 1);
  assert.equal(env.data.candidatesTotal, 0);
  assert.equal(env.meta.coverage.fetchedRows, 1);
  assert.equal(env.meta.coverage.apiPaginationComplete, false);
  assert.equal(env.meta.coverage.truncatedByProduct, true);
  assert.ok(env.meta.coverage.stoppedBecause.includes("maxFetchRows"));
  assert.ok(env.meta.warnings.some(w => w.code === "SOURCE_LIMIT"));
});

test("aggregate changes require both observations and preserve a measured drop to zero", async () => {
  const before = { ...row(null, 120), impressions: 1200, ctr: 0.1 };
  const zero = { ...row(null, 0), impressions: 0 };
  for (const [current, prior, observed] of [
    [[], [before], false], [[before], [], false], [[], [], false], [[zero], [before], true],
  ]) {
    const { deps } = fixture(q => q.startDate === range.startDate ? current : prior);
    const totals = await tools.gscComparePeriods({ ...range, dimension: "none" }, deps);
    const overview = await tools.gscPerformanceOverview({ ...range, includeComparison: true, includeTimeline: false }, deps);
    for (const result of [totals.data, overview.data.comparison]) {
      assert.equal(result.changeObserved, observed);
      assert.equal(result.deltaClicks, observed ? -120 : null);
      assert.equal(result.deltaImpressions, observed ? -1200 : null);
      assert.equal(result.deltaClicksPct, observed ? -100 : null);
      assert.equal(result.deltaClicksPctReason, undefined);
      assert.equal(result.deltaImpressionsPctReason, undefined);
    }
    assert.equal(overview.data.comparison.deltaImpressionsPct, observed ? -100 : null);
  }
});

test("aggregate zero baselines identify the affected metrics individually", async () => {
  for (const impressions of [0, 500]) {
    const { deps } = fixture(q => q.startDate === range.startDate
      ? [row(null, 10)] : [{ ...row(null, 0), impressions }]);
    const totals = await tools.gscComparePeriods({ ...range, dimension: "none" }, deps);
    const overview = await tools.gscPerformanceOverview({ ...range, includeComparison: true, includeTimeline: false }, deps);
    for (const result of [totals.data, overview.data.comparison]) {
      assert.equal(result.changeObserved, true);
      assert.equal(result.deltaClicks, 10);
      assert.equal(result.deltaClicksPct, null);
      assert.equal(result.deltaClicksPctReason, "ZERO_BASELINE");
      assert.equal(result.deltaImpressions, 1000 - impressions);
      assert.equal(result.deltaImpressionsPct, impressions ? 100 : null);
      assert.equal(result.deltaImpressionsPctReason, impressions ? undefined : "ZERO_BASELINE");
    }
  }
});

test("comparison and cannibalization reject unsupported scope before querying overall traffic", async () => {
  const { deps, calls } = fixture(() => []);
  for (const call of [tools.gscComparePeriods, tools.gscDetectCannibalization]) {
    const e = await call({ ...range, dimension: "page", scope: "generativeAi" }, deps);
    assert.equal(e.error?.code, "INVALID_ARGUMENT");
    assert.match(e.error.message, /scope/);
  }
  assert.equal(calls.length, 0);
});

test("positionless page comparisons return null and query-based candidates reject these surfaces", async () => {
  for (const searchType of ["discover", "googleNews"]) {
    const { deps } = fixture(q => ["a", "b"].map(page => ({
      keys: q.dimensions.length === 1 ? [page] : ["topic", page], clicks: 3, impressions: 300, ctr: 0.01,
    })));
    const input = { ...range, searchType };
    const cmp = await tools.gscComparePeriods({ ...input, dimension: "page" }, deps);
    assert.equal(cmp.data.compared[0].current.position, null);
    const cann = await tools.gscDetectCannibalization(input, deps);
    assert.equal(cann.error?.code, "INVALID_ARGUMENT");
    assert.match(cann.error.message, /query/);
  }
});

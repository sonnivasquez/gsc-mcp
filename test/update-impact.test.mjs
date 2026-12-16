import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const ui = await import("../dist/tools/update-impact.js");
const tools = await import("../dist/gsc/tools.js");
const { RequestBudget } = await import("../dist/gsc/budget.js");

const SITE = "sc-domain:example.com";
const WINDOW = { startDate: "2024-03-01", endDate: "2024-03-31" };
const BASELINE = { startDate: "2024-02-01", endDate: "2024-02-29" };

const provider = {
  describe: () => ({ mode: "oauth", scopeTier: "readonly" }),
  getAccessToken: async () => "tok",
};

test("official incident history uses Pacific rollout windows and excludes outages and preannouncements", async () => {
  const core = {
    service_name: "Ranking", external_desc: "March 2024 core update",
    uri: "incidents/testCore", begin: "2024-03-06T01:00:00Z", end: "2024-04-20T05:00:00Z",
  };
  const history = [
    core,
    { ...core, service_name: "Serving", external_desc: "Serving issue" },
    { ...core, external_desc: "March spam update", end: undefined,
      updates: [{ text: "Preannounced the March spam update. It is scheduled to be released later." }] },
    { ...core, external_desc: "Ranking outage" },
  ];
  let url;
  const out = await ui.checkUpdateImpact({ siteUrl: SITE, ...WINDOW }, {
    dropEngine: dropStub([]), useCache: false,
    feedFetch: async (endpoint) => {
      url = endpoint;
      return { status: 200, text: JSON.stringify(history) };
    },
  });
  assert.equal(url, "https://status.search.google.com/incidents.json");
  assert.equal(out.data.feed.source, "live");
  assert.equal(out.data.overlapsTotal, 1);
  const [entry] = out.data.overlaps;
  assert.deepEqual([entry.startDate, entry.endDate, entry.overlapDays], ["2024-03-05", "2024-04-19", 27]);
  assert.equal(entry.url, "https://status.search.google.com/incidents/testCore");
});

test("failed or malformed feed responses cannot be presented as a live zero", async () => {
  for (const response of [{ status: 503, text: "<html>busy</html>" }, { status: 200, text: "<html>busy</html>" }, {status: 200, text: "[{}]"}]) {
    const out = await ui.checkUpdateImpact({ siteUrl: SITE, ...WINDOW }, {
      dropEngine: dropStub([]), useCache: false, feedFetch: async () => response,
    });
    assert.equal(out.data.feed.source, "snapshot");
    assert.ok(out.meta.warnings.some(w => w.code === "FEED_FALLBACK"));
  }
});

function rss(items) {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<rss version="2.0"><channel><title>Google Search Status Dashboard</title>` +
    items.join("") +
    `</channel></rss>`
  );
}

const item = (title, link, pubDate) =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${pubDate}</pubDate></item>`;

const CORE_ITEM = item(
  "March 2024 core update",
  "https://status.search.google.com/incidents/core-mar-2024",
  "Tue, 05 Mar 2024 12:00:00 GMT"
);
const SPAM_ITEM = item(
  "March 2024 spam update",
  "https://status.search.google.com/incidents/spam-mar-2024",
  "Wed, 20 Mar 2024 12:00:00 GMT"
);
const OLD_ITEM = item(
  "October 2023 spam update",
  "https://status.search.google.com/incidents/spam-oct-2023",
  "Wed, 04 Oct 2023 12:00:00 GMT"
);

test("omitting dates uses the same 28 Pacific days for Google and the dashboard", async () => {
  const requests = [];
  const result = await ui.checkUpdateImpact({ siteUrl: SITE }, {
    provider, allowlist: [SITE], useCache: false,
    fetchImpl: async (_, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({ rows: [] });
    },
    feedFetch: async () => ({ status: 200, text: rss([OLD_ITEM]) }),
  });
  assert.equal(result.status, "ok");
  assert.equal(requests.length, 2);
  const { startDate, endDate } = result.data.dropWindow;
  assert.deepEqual([requests[0].startDate, requests[0].endDate], [startDate, endDate]);
  assert.equal(Date.parse(endDate) - Date.parse(startDate), 27 * 86400000);
});

function dropStub(calls, drops = [{ key: "https://example.com/a" }]) {
  return async (input, toolDeps) => {
    calls.push({ input, toolDeps });
    return {
      status: "ok",
      data: { drops, vanished: [], baselinePeriod: BASELINE },
      meta: { warnings: [] },
      error: null,
    };
  };
}

function gscFetch(rows) {
  return async () =>
    new Response(JSON.stringify({ rows }), { status: 200 });
}

test("a missing key is counted separately from an observed drop above the threshold", async () => {
  const result = await ui.checkUpdateImpact({ siteUrl: SITE, ...WINDOW, minAbsLoss: 100 }, {
    provider, allowlist: [SITE], useCache: false,
    fetchImpl: async (_, init) => {
      const current = JSON.parse(init.body).startDate === WINDOW.startDate;
      return Response.json({ rows: current ? [] : [{ keys: ["/absent"], clicks: 6, impressions: 60, ctr: 0.1, position: 7 }] });
    },
    feedFetch: async () => ({ status: 200, text: rss([CORE_ITEM]) }),
  });
  assert.equal(result.data.dropsAnalyzed, 1);
  assert.equal(result.data.observedDrops, 0);
  assert.equal(result.data.notObservedInCurrent, 1);
});

test("reports overlaps with coincidence language, confidence and links", async () => {
  const calls = [];
  const budget = new RequestBudget();
  const env = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW },
    {
      provider,
      budget,
      allowlist: [SITE],
      useCache: false,
      dropEngine: dropStub(calls),
      feedFetch: async () => ({ status: 200, text: rss([CORE_ITEM, OLD_ITEM]) }),
    }
  );
  assert.equal(env.status, "ok");
  assert.equal(env.data.siteUrl, SITE);
  assert.deepEqual(env.data.dropWindow, WINDOW);
  assert.deepEqual(env.data.baselinePeriod, BASELINE);
  assert.equal(env.data.overlapsTotal, 1);
  const [overlap] = env.data.overlaps;
  assert.equal(overlap.name, "March 2024 core update");
  assert.equal(overlap.type, "core");
  assert.equal(overlap.url, "https://status.search.google.com/incidents/core-mar-2024");
  assert.equal(overlap.confidence, "high");
  assert.match(overlap.language, /coincides with/);
  assert.match(env.data.disclaimer, /coincidence only/i);
  assert.match(env.data.disclaimer, /out of scope/);
  assert.ok(!JSON.stringify(env).match(/caused by/i), "never attributes causation");
  assert.ok(env.meta.warnings.some((w) => w.code === "NO_CAUSALITY"));
  assert.equal(env.data.feed.source, "live");
  assert.equal(env.data.feed.historyFloor, "2022-12-14");
  assert.equal(env.meta.provenance.siteUrl, SITE);
  assert.deepEqual(env.meta.provenance.period, WINDOW);
  assert.equal(env.meta.coverage.fetchedRows, 2);
  assert.equal(env.meta.coverage.returnedRows, 1);
  // One shared budget: the stub saw the exact instance the caller passed.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].toolDeps.budget, budget);
});

test("type filter narrows to one family and rejects unknown filters", async () => {
  const calls = [];
  const spamOnly = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW, updateType: "spam" },
    {
      provider,
      allowlist: [SITE],
      useCache: false,
      dropEngine: dropStub(calls),
      feedFetch: async () => ({ status: 200, text: rss([CORE_ITEM, SPAM_ITEM]) }),
    }
  );
  assert.equal(spamOnly.status, "ok");
  assert.equal(spamOnly.data.overlapsTotal, 1);
  assert.equal(spamOnly.data.overlaps[0].type, "spam");
  assert.deepEqual(spamOnly.meta.coverage.stoppedBecause, ["type_filter"]);

  let feedCalls = 0;
  const bad = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW, updateType: "panda" },
    {
      provider,
      allowlist: [SITE],
      useCache: false,
      dropEngine: dropStub([]),
      feedFetch: async () => {
        feedCalls++;
        return { status: 200, text: rss([CORE_ITEM]) };
      },
    }
  );
  assert.equal(bad.status, "error");
  assert.equal(bad.error.code, "INVALID_ARGUMENT");
  assert.equal(feedCalls, 0);
});

test("honest empty state when nothing overlaps the window", async () => {
  const env = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW },
    {
      provider,
      allowlist: [SITE],
      useCache: false,
      dropEngine: dropStub([]),
      feedFetch: async () => ({ status: 200, text: rss([OLD_ITEM]) }),
    }
  );
  assert.equal(env.status, "ok");
  assert.deepEqual(env.data.overlaps, []);
  assert.equal(env.data.overlapsTotal, 0);
  assert.ok(env.meta.warnings.some((w) => w.code === "NO_OVERLAP"));
  assert.ok(env.data.disclaimer.length > 0);
});

test("a failed feed may reuse only a fresh, structurally valid cache", async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "gsc-feed-"));
  const input = { siteUrl: SITE, ...WINDOW };
  const load = feedFetch => ui.checkUpdateImpact(input, { cacheDir, dropEngine: dropStub([]), feedFetch });
  const unavailable = () => load(async () => { throw new Error("offline"); });
  try {
    const live = await load(async () => ({ status: 200, text: rss([CORE_ITEM]) }));
    const cached = await unavailable();
    assert.equal(live.meta.cacheHit, false);
    assert.equal(cached.meta.cacheHit, true);
    assert.equal(cached.data.feed.source, "cache");
    assert.deepEqual(cached.data.overlaps, live.data.overlaps);
    const item = ui.CURATED_UPDATES[1];
    for (const [offset, items] of [
      [0, [null]], [0, [{ ...item, startDate: "2024-02-31" }]],
      [0, [{ ...item, endDate: "2024-01-01" }]], [0, [{ ...item, url: "bad" }]],
      [-ui.UPDATE_FEED_CACHE_TTL_MS - 5000, [item]], [60000, [item]],
    ]) {
      const fetchedAt = new Date(Date.now() + offset).toISOString();
      writeFileSync(join(cacheDir, ui.UPDATE_FEED_CACHE_FILE), JSON.stringify({ fetchedAt, items }));
      const fallback = await unavailable();
      assert.equal(fallback.data?.feed.source, "snapshot");
    }
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

test("feed failure falls back to the curated snapshot", async () => {
  const snapshot = [
    {
      name: "Test core update",
      type: "core",
      startDate: "2024-03-10",
      endDate: "2024-03-24",
      status: "completed",
      url: "https://status.search.google.com/",
    },
  ];
  const env = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW },
    {
      provider,
      allowlist: [SITE],
      useCache: false,
      dropEngine: dropStub([]),
      curatedUpdates: snapshot,
      feedFetch: async () => {
        throw new Error("socket hang up");
      },
    }
  );
  assert.equal(env.status, "ok");
  assert.equal(env.data.feed.source, "snapshot");
  assert.equal(env.data.overlapsTotal, 1);
  assert.equal(env.data.overlaps[0].name, "Test core update");
  assert.equal(env.data.overlaps[0].overlapDays, 15);
  assert.ok(env.meta.warnings.some((w) => w.code === "FEED_FALLBACK"));
});

test("allowlist denial happens before any GSC or feed fetch", async () => {
  let gscCalls = 0;
  let feedCalls = 0;
  let engineCalls = 0;
  const env = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW },
    {
      provider,
      fetchImpl: async () => {
        gscCalls++;
        return new Response("{}", { status: 200 });
      },
      allowlist: ["sc-domain:other.example"],
      useCache: false,
      dropEngine: async () => {
        engineCalls++;
        throw new Error("engine must stay untouched");
      },
      feedFetch: async () => {
        feedCalls++;
        return { status: 200, text: rss([CORE_ITEM]) };
      },
    }
  );
  assert.equal(env.status, "error");
  assert.equal(env.error.code, "PROPERTY_NOT_ALLOWED");
  assert.equal(gscCalls, 0);
  assert.equal(feedCalls, 0);
  assert.equal(engineCalls, 0);
});

test("shares one RequestBudget with the real drop engine", async () => {
  const rows = [
    { keys: ["https://example.com/a"], clicks: 100, impressions: 1000, ctr: 0.1, position: 5 },
  ];
  const budget = new RequestBudget();
  const env = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW },
    {
      provider,
      fetchImpl: gscFetch(rows),
      budget,
      allowlist: [SITE],
      useCache: false,
      feedFetch: async () => ({ status: 200, text: rss([CORE_ITEM]) }),
    }
  );
  assert.equal(env.status, "ok");
  assert.equal(budget.attemptsUsed, 2);
  assert.equal(env.meta.googleDataAttempts, 2);

  const exhausted = await ui.checkUpdateImpact(
    { siteUrl: SITE, ...WINDOW },
    {
      provider,
      fetchImpl: gscFetch(rows),
      budget: new RequestBudget(0),
      allowlist: [SITE],
      useCache: false,
      feedFetch: async () => ({ status: 200, text: rss([CORE_ITEM]) }),
    }
  );
  assert.equal(exhausted.status, "error");
  assert.equal(exhausted.error.code, "REQUEST_BUDGET_EXCEEDED");
});

test("catalog holds 34 tools including the new read tool", () => {
  assert.equal(tools.CANONICAL_TOOLS.length, 34);
  const entry = tools.CANONICAL_TOOLS.find((t) => t.name === "gsc_check_update_impact");
  assert.ok(entry);
  assert.equal(entry.kind, "read");
});

test("impact counts all retrieved drops and missing keys before the 50-row previews", async () => {
  const queries = [];
  const deps = {
    provider, allowlist: [SITE], useCache: false,
    feedFetch: async () => ({ status: 200, text: rss([OLD_ITEM]) }),
    fetchImpl: async (_, init) => {
      const query = JSON.parse(init.body);
      queries.push(query);
      const current = query.startDate === WINDOW.startDate;
      const clicks = current ? 10 : 30;
      const rows = Array.from({ length: current ? 60 : 115 }, (_, i) => ({
        keys: ["/" + i], clicks, impressions: 100, ctr: clicks / 100, position: 3,
      }));
      return Response.json({ rows: rows.slice(query.startRow, query.startRow + query.rowLimit) });
    },
  };
  const full = await ui.checkUpdateImpact({ siteUrl: SITE, ...WINDOW }, deps);
  assert.equal(full.data.observedDrops, 60);
  assert.equal(full.data.notObservedInCurrent, 55);
  assert.equal(full.data.dropsAnalyzed, 115);
  assert.equal(full.meta.coverage.truncatedByProduct, false);
  assert.equal(queries.length, 2);

  const limited = await ui.checkUpdateImpact({ siteUrl: SITE, ...WINDOW, maxFetchRows: 20 }, deps);
  assert.equal(limited.data.observedDrops, 20);
  assert.equal(limited.meta.coverage.apiPaginationComplete, false);
  assert.equal(limited.meta.coverage.truncatedByProduct, true);
  assert.ok(limited.meta.coverage.stoppedBecause.includes("maxFetchRows"));
  assert.ok(limited.meta.warnings.some(w => w.code === "SOURCE_LIMIT"));
  assert.equal(queries.length, 4);
});

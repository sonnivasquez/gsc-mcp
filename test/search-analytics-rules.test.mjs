import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { google } from 'googleapis';
import { MCP_TEST_TIMEOUT_MS, withMcpClient } from './helpers/mcp-client.mjs';

const dist = process.env.AUDIT_TEST_DIST || resolve('dist');
const load = (path) => import(pathToFileURL(resolve(dist, path)).href);
const { FetchGscDataSource } = await load('gsc/client.js');
const { gscCapabilities, gscContentDecay, gscPerformanceOverview, gscQueryPages, gscSearchAnalytics } = await load('gsc/tools.js');
const { RequestBudget } = await load('gsc/budget.js');
const { fetchAllRows } = await load('analytics.js');
const { setInstanceAllowlist } = await load('profiles.js');
const SITE = 'sc-domain:example.com';
const range = { startDate: '2026-08-01', endDate: '2026-08-28' };
const provider = { getAccessToken: async () => 'token', describe: () => ({ mode: 'oauth', scopeTier: 'readonly' }) };
const filter = (dimension, expression = 'x', operator = 'equals') => ({ dimension, expression, operator });
const list = (dimension, ...expressions) => ({ dimension, expressions });
const row = (keys, clicks = 1) => ({ keys, clicks, impressions: 4, ctr: clicks / 4, position: 2 });
const metadata = { first_incomplete_date: '2026-08-27' };
function fixture(respond = () => ({ rows: [], responseAggregationType: 'byProperty', metadata })) {
  const calls = [];
  const deps = {
    provider,
    allowlist: [SITE],
    fetchImpl: async (_url, init) => {
      calls.push(JSON.parse(init.body));
      return Response.json(respond(calls.length - 1));
    },
  };
  return { calls, deps, source: new FetchGscDataSource(provider, deps) };
}

test('report and aggregation rules are enforced before transport', async () => {
  const { source, calls } = fixture();
  const cases = [
    { searchType: 'discover', dimensions: ['query'] },
    { searchType: 'discover', dimensions: ['page'], filters: [filter('device')] },
    { searchType: 'googleNews', dimensions: ['query'] },
    { searchType: 'googleNews', dimensions: ['page'], filters: [filter('query')] },
    { dimensions: ['page'], aggregationType: 'byProperty' },
    { dimensions: ['country'], filters: [filter('page')], aggregationType: 'byProperty' },
    { dimensions: ['country'], searchType: 'googleNews', aggregationType: 'byProperty' },
    { dimensions: ['country'], searchType: 'discover', aggregationType: 'byProperty' },
    { dimensions: ['searchAppearance', 'page'] },
    { dimensions: ['page'], filters: [filter('searchAppearance', 'x', 'contains')] },
    { dimensions: ['country'], aggregationType: 'byNewsShowcasePanel', searchType: 'googleNews' },
  ];
  for (const query of cases) await assert.rejects(source.queryAnalytics(SITE, { ...range, ...query }), e => e.code === 'INVALID_ARGUMENT' && !!e.suggestedAction);
  assert.equal(calls.length, 0);
});

test('brand, list and multimodal validation rejects invalid analytics before HTTP', async () => {
  const { calls, deps } = fixture();
  const cases = [
    [{ dimensions: ['brandedClassification'], filters: [filter('query')] }, /query filter/],
    [{ filters: [filter('brandedClassification', 'BRANDED'), filter('query')] }, /query filter/],
    [{ filters: [filter('brandedClassification', 'BRANDED', 'contains')] }, /require equals/],
    [{ filters: [filter('brandedClassification', 'UNKNOWN')] }, /require equals/],
    [{ filterLists: [] }, /must contain/],
    [{ filterLists: null }, /must contain/],
    [{ filterLists: list('device', 'MOBILE') }, /must contain/],
    [{ filterLists: [list('device')] }, /must contain/],
    [{ filterLists: [list('country', 123)] }, /must contain/],
    [{ filterLists: [list('page', 'x')] }, /must contain/],
    [{ filterLists: [{ ...list('device', 'MOBILE'), operator: 'notEquals' }] }, /must contain/],
    [{ filterLists: [list('country', 'PE')] }, /three-letter/],
    [{ filterLists: [list('device', 'WATCH')] }, /DESKTOP, MOBILE, or TABLET/],
    [{ filterLists: [list('country', 'PER')], filters: [filter('country', 'USA')] }, /both filters and filterLists/],
    [{ searchType: 'discover', filterLists: [list('device', 'MOBILE')] }, /discover.*device/],
    [{ searchType: 'webMultimodal', dimensions: ['query'] }, /webMultimodal.*query dimension/],
    [{ searchType: 'webMultimodal', filters: [filter('query', 'example')] }, /webMultimodal.*query.*filter/],
    [{ searchType: 'webMultimodal', filters: [filter('query', 'example', 'includingRegex')], filterLists: [list('country', 'PER')] }, /webMultimodal.*query.*filter/],
  ];
  for (const [query, message] of cases) {
    const result = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['date'], ...query }, deps);
    assert.equal(result.status, 'error');
    assert.equal(result.error.code, 'INVALID_ARGUMENT');
    assert.match(result.error.message, message);
    assert.ok(result.error.suggestedAction);
  }
  assert.deepEqual(calls, []);
});

test('the stdio MCP tool rejects multimodal query grouping and filtering before Google', { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  await withMcpClient({ name: 'multimodal-query-validation', env: { GSC_SITE_URLS: SITE } }, async (client, options) => {
    const cases = [
      { dimensions: ['query'] },
      { dimensions: ['page'], filters: [filter('query', 'example')] },
    ];
    for (const args of cases) {
      const result = await client.callTool({
        name: 'gsc_search_analytics',
        arguments: { ...range, siteUrl: SITE, searchType: 'webMultimodal', ...args },
      }, undefined, options);
      const payload = JSON.parse(result.content[0].text);
      assert.equal(payload.status, 'error');
      assert.equal(payload.error.code, 'INVALID_ARGUMENT');
      assert.match(payload.error.suggestedAction, /Remove query from dimensions and filters/);
      assert.equal(payload.meta.googleDataAttempts, 0);
      assert.equal(payload.meta.oauthAttempts, 0);
    }
  });
});

test('analytics failures report the Google attempts spent by the request', async () => {
  const input = { ...range, siteUrl: SITE, dimensions: ['page'] };
  const cases = [
    { status: 400, code: 'INVALID_ARGUMENT', retryable: false, attempts: 1, priorAttempts: 1 },
    { status: 429, code: 'RATE_LIMITED', retryable: true, attempts: 2, priorAttempts: 0 },
  ];
  for (const expected of cases) {
    const budget = new RequestBudget(expected.attempts + expected.priorAttempts);
    if (expected.priorAttempts) await budget.run(async () => undefined);
    let calls = 0;
    const deps = {
      provider,
      allowlist: [SITE],
      budget,
      fetchImpl: async () => {
        calls++;
        return Response.json({ error: { message: 'fixture provider error' } }, {
          status: expected.status,
          headers: { 'retry-after': '0' },
        });
      },
    };
    const rejected = await gscSearchAnalytics({ ...input, searchType: 'webMultimodal', dimensions: ['query'] }, deps);
    assert.equal(rejected.error.code, 'INVALID_ARGUMENT');
    assert.equal(rejected.meta.googleDataAttempts, 0);
    assert.equal(calls, 0);

    const failure = await gscSearchAnalytics(input, deps);
    assert.equal(failure.status, 'error');
    assert.equal(failure.error.code, expected.code);
    assert.equal(failure.error.retryable, expected.retryable);
    assert.equal(calls, expected.attempts);
    assert.equal(failure.meta.googleDataAttempts, expected.attempts);
  }
});

test('concurrent analytics calls report their own attempts and share the budget limit', async () => {
  const input = { ...range, siteUrl: SITE };
  const budget = new RequestBudget(2);
  const { promise: bothStarted, resolve: startResponses } = Promise.withResolvers();
  let calls = 0;
  const deps = {
    provider,
    allowlist: [SITE],
    budget,
    fetchImpl: async (_url, init) => {
      const { dimensions } = JSON.parse(init.body);
      if (++calls === 2) startResponses();
      await bothStarted;
      return dimensions.includes('page')
        ? Response.json({ rows: [] })
        : Response.json({ error: { message: 'fixture provider error' } }, { status: 400 });
    },
  };

  const [success, failure] = await Promise.all([
    gscSearchAnalytics({ ...input, dimensions: ['page'] }, deps),
    gscSearchAnalytics({ ...input, dimensions: ['date'] }, deps),
  ]);
  assert.equal(success.status, 'ok');
  assert.equal(success.meta.googleDataAttempts, 1);
  assert.equal(failure.error.code, 'INVALID_ARGUMENT');
  assert.equal(failure.meta.googleDataAttempts, 1);

  const exhausted = await gscSearchAnalytics({ ...input, dimensions: ['page'] }, deps);
  assert.equal(exhausted.error.code, 'REQUEST_BUDGET_EXCEEDED');
  assert.equal(exhausted.meta.googleDataAttempts, 0);
  assert.equal(budget.attemptsUsed, 2);
  assert.equal(calls, 2);
});

test('brand grouping and exact filter preserve query grouping, key order and metrics', async () => {
  const dimensions = ['query', 'brandedClassification'];
  const filters = [filter('brandedClassification', 'BRANDED')];
  const filterLists = [list('country', 'PER', 'MEX'), list('device', 'MOBILE', 'TABLET')];
  const branded = row(['brand example', 'BRANDED'], 2);
  const { calls, deps } = fixture(() => ({ rows: [branded], responseAggregationType: 'byProperty' }));
  const result = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions, filters, filterLists }, deps);
  assert.equal(result.status, 'ok');
  assert.deepEqual(calls, [{
    ...range, dimensions, dimensionFilterGroups: [{ filters, filterLists }], type: 'web',
    dataState: 'final', rowLimit: 5001, startRow: 0,
  }]);
  assert.deepEqual(result.data.rows, [branded]);
  assert.deepEqual(result.data.dimensions, dimensions);
  assert.equal(result.data.responseAggregationType, 'by_row');
  assert.equal(result.data.upstreamAggregationType, 'byProperty');
  const capabilities = gscCapabilities(deps).data;
  assert.ok(capabilities.supportedDimensions.includes('brandedClassification'));
  assert.ok(capabilities.supportedSearchTypes.includes('webMultimodal'));
  assert.deepEqual(capabilities.searchAnalyticsFilterListDimensions, ['country', 'device']);
});

test('multimodal lists retain each condition across pages and honor budgets and allowlists', async () => {
  const filterLists = [list('country', 'PER', 'MEX'), list('country', 'PER', 'COL'), list('device', 'MOBILE')];
  const first = row(['one']);
  const second = row(['two']);
  const { calls, deps } = fixture(index => ({ rows: index === 0 ? [first] : [], metadata }));
  const budget = new RequestBudget(2);
  const source = new FetchGscDataSource(provider, { ...deps, budget });
  const query = { ...range, dimensions: ['page'], searchType: 'webMultimodal', filterLists, rowLimit: 1 };
  await assert.rejects(source.queryAnalytics('sc-domain:other.example', query), e => e.code === 'PROPERTY_NOT_ALLOWED');
  assert.deepEqual(calls, []);
  const result = await source.queryAnalytics(SITE, query);
  const expected = {
    ...range, dimensions: ['page'], dimensionFilterGroups: [{ filterLists }], type: 'webMultimodal',
    dataState: 'final', rowLimit: 1, startRow: 0,
  };
  assert.deepEqual(calls, [expected, { ...expected, startRow: 1 }]);
  assert.deepEqual(result.rows, [first]);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.metadata, metadata);
  assert.equal(result.pagesFetched, 2);
  assert.equal(budget.attemptsUsed, 2);
  await assert.rejects(source.queryAnalytics(SITE, query), e => e.code === 'REQUEST_BUDGET_EXCEEDED');
  assert.equal(calls.length, 2);

  const paged = fixture(index => ({ rows: index === 0 ? [first, second] : [] }));
  const capped = await paged.source.queryAnalytics(SITE, { ...query, rowLimit: 2, maxFetchRows: 2 });
  assert.equal(capped.truncated, true);
  assert.equal(paged.calls.length, 1);
});

test('valid simple filters pass through and missing rows stay empty', async () => {
  const { calls, deps } = fixture(() => ({}));
  const filters = [filter('page', 'https://example.com/')];
  const result = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['page'], searchType: 'webMultimodal', filters }, deps);
  assert.equal(result.status, 'ok');
  assert.deepEqual(calls, [{
    ...range, dimensions: ['page'], dimensionFilterGroups: [{ filters }], type: 'webMultimodal',
    dataState: 'final', rowLimit: 5001, startRow: 0,
  }]);
  assert.deepEqual(result.data.rows, []);
  assert.equal(result.data.responseAggregationType, 'by_row');
  assert.equal(result.data.upstreamAggregationType, undefined);
  assert.equal(result.meta.coverage.sourceGuarantee, 'top_rows_not_exhaustive');
  const brand = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['date'], filters: [filter('brandedClassification', 'NON_BRANDED')] }, deps);
  assert.equal(brand.status, 'ok');
  assert.equal(calls[1].dimensionFilterGroups[0].filters[0].expression, 'NON_BRANDED');
  assert.deepEqual(brand.data.rows, []);

  const webFilters = [filter('query', 'example', 'includingRegex')];
  const web = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['page'], searchType: 'web', filters: webFilters }, deps);
  assert.equal(web.status, 'ok');
  assert.deepEqual(calls[2].dimensionFilterGroups, [{ filters: webFilters }]);
});

test('derived tools keep their existing search types and do not forward filter lists', async () => {
  const { calls, deps } = fixture();
  const input = { ...range, siteUrl: SITE, searchType: 'webMultimodal' };
  for (const run of [gscPerformanceOverview, gscContentDecay, gscQueryPages]) {
    const result = await run({ ...input, query: 'example' }, deps);
    assert.equal(result.status, 'error');
    assert.equal(result.error.code, 'INVALID_ARGUMENT');
    assert.match(result.error.message, /webMultimodal/);
  }
  assert.deepEqual(calls, []);
  const result = await gscQueryPages({ ...input, searchType: 'web', query: 'example', filterLists: [list('device', 'MOBILE')] }, deps);
  assert.equal(result.status, 'ok');
  assert.deepEqual(calls[0].dimensionFilterGroups, [{ filters: [filter('query', 'example')] }]);
});

test('coverage distinguishes discarded rows from an exact limit at the end of pagination', async () => {
  const sample = row(['example']);
  for (const count of [6000, 5000]) {
    const { calls, deps } = fixture(() => ({ rows: Array(count).fill(sample), responseAggregationType: 'byProperty', metadata }));
    const result = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['query'], maxFetchRows: 5000 }, deps);
    assert.equal(result.status, 'ok');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].rowLimit, 5001);
    assert.equal(result.meta.coverage.fetchedRows, 5000);
    assert.equal(result.meta.coverage.returnedRows, 50);
    assert.equal(result.meta.coverage.apiPaginationComplete, count === 5000);
    assert.deepEqual(result.meta.coverage.stoppedBecause, count > 5000 ? ['maxFetchRows'] : []);
    assert.equal(result.meta.coverage.truncatedByProduct, true);
    assert.equal(result.data.responseAggregationType, 'by_row');
    assert.equal(result.data.upstreamAggregationType, 'byProperty');
    assert.deepEqual(result.data.metadata, metadata);
  }
  const { deps } = fixture(() => ({ rows: Array(50).fill(sample) }));
  const exact = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['query'], maxFetchRows: 50, resultLimit: 50 }, deps);
  assert.equal(exact.meta.coverage.apiPaginationComplete, true);
  assert.equal(exact.meta.coverage.truncatedByProduct, false);
});

test('news query and valid aggregation pass through; hourly metadata survives', async () => {
  const { calls, deps } = fixture();
  const result = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['query'], searchType: 'news', aggregationType: 'byProperty' }, deps);
  assert.equal(result.status, 'ok'); assert.equal(calls[0].type, 'news'); assert.equal(calls[0].aggregationType, 'byProperty');
  const hourly = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['hour'], dataState: 'hourly_all' }, deps);
  assert.equal(hourly.status, 'ok'); assert.equal(calls[1].dataState, 'hourly_all'); assert.equal(hourly.data.metadata.first_incomplete_date, '2026-08-27');
  assert.equal(hourly.data.upstreamAggregationType, 'byProperty');
  const valid = await gscSearchAnalytics({ ...range, siteUrl: SITE, dimensions: ['country'], searchType: 'googleNews', aggregationType: 'byNewsShowcasePanel', filters: [filter('searchAppearance', 'NEWS_SHOWCASE')] }, deps);
  assert.equal(valid.status, 'ok'); assert.equal(calls[2].aggregationType, 'byNewsShowcasePanel');
});

test('legacy client applies the same rules before querying and passes valid aggregation', async () => {
  setInstanceAllowlist(null); let calls = 0; let body;
  const client = { searchanalytics: { query: async request => { calls++; body = request.requestBody; return { data: { rows: [] } }; } } };
  await assert.rejects(fetchAllRows({ ...range, dimensions: ['page'], aggregationType: 'byProperty' }, SITE, client), e => e.code === 'INVALID_ARGUMENT');
  assert.equal(calls, 0);
  await fetchAllRows({ ...range, dimensions: ['query'], type: 'news', aggregationType: 'byProperty' }, SITE, client);
  assert.equal(calls, 1); assert.equal(body.type, 'news'); assert.equal(body.aggregationType, 'byProperty');
});

test('legacy validation sees filter groups together and rejects before SDK calls', async () => {
  const calls = [];
  const client = { searchanalytics: { query: async request => calls.push(request) } };
  const cases = [
    { dimensionFilterGroups: [{ filters: [filter('brandedClassification', 'BRANDED')] }, { filters: [filter('query')] }] },
    { dimensions: ['brandedClassification'], dimensionFilterGroups: [{ filterLists: [list('device', 'MOBILE')] }, { filters: [filter('query')] }] },
    { dimensionFilterGroups: [{ filterLists: [list('country', 'PER')] }, { filters: [filter('country', 'PER')] }] },
    { dimensionFilterGroups: [{ filters: [filter('country', 'PER')] }, { filterLists: [list('country', 'PER')] }] },
    { dimensionFilterGroups: [{ filterLists: [] }, { filterLists: [list('country', 'PER')] }] },
    { dimensionFilterGroups: [{ filterLists: [list('device')] }] },
    { dimensionFilterGroups: [{ filterLists: [list('device', 'UNKNOWN')] }] },
    { type: 'discover', dimensionFilterGroups: [{ filterLists: [list('device', 'MOBILE')] }] },
    { type: 'webMultimodal', dimensions: ['query'] },
    { type: 'webMultimodal', dimensionFilterGroups: [{ filterLists: [list('country', 'PER')] }, { filters: [filter('query', 'example')] }] },
  ];
  for (const query of cases) {
    await assert.rejects(fetchAllRows({ ...range, dimensions: ['date'], ...query }, SITE, client), e => e.code === 'INVALID_ARGUMENT' && !!e.suggestedAction);
  }
  assert.deepEqual(calls, []);
});

test('legacy googleapis serializes list-only groups and preserves the payload across pages', async () => {
  const bodies = [];
  const sample = row(['https://example.com/']);
  const client = google.searchconsole({
    version: 'v1',
    fetchImplementation: async (url, init) => {
      assert.ok(String(url).endsWith('/sites/sc-domain%3Aexample.com/searchAnalytics/query'));
      assert.equal(init.method, 'POST');
      bodies.push(JSON.parse(init.body));
      return Response.json(bodies.length === 1 ? { rows: [sample] } : {});
    },
  });
  const dimensionFilterGroups = [
    { groupType: 'and', filterLists: [list('country', 'PER', 'MEX'), list('country', 'PER', 'COL')] },
    { filters: [filter('page', 'https://example.com/')], filterLists: [list('device', 'MOBILE')] },
  ];
  const params = { ...range, dimensions: ['page'], dimensionFilterGroups, rowLimit: 1 };
  const rows = await fetchAllRows({ ...params, type: 'webMultimodal', aggregationType: 'auto' }, SITE, client);
  const expected = { ...params, dataState: 'all', startRow: 0, type: 'webMultimodal', aggregationType: 'auto' };
  assert.deepEqual(bodies, [expected, { ...expected, startRow: 1 }]);
  assert.deepEqual(rows, [sample]);

  const brand = {
    ...range, dimensions: ['brandedClassification', 'query'],
    dimensionFilterGroups: [{ filters: [filter('brandedClassification', 'NON_BRANDED')] }],
  };
  assert.deepEqual(await fetchAllRows(brand, SITE, client), []);
  assert.deepEqual(bodies[2], { ...brand, rowLimit: 25000, startRow: 0, dataState: 'all' });
});

const aiInput = { ...range, siteUrl: SITE, scope: 'generativeAi', dimensions: ['page'] };
const aiRow = { keys: ['https://example.com/guide'], clicks: 3, impressions: 12, ctr: 0.25 };

test('AI rows, datasets and pagination preserve scope and never invent a position', async () => {
  const { DatasetStore } = await load('gsc/datasets.js');
  for (const searchType of ['web', 'webMultimodal', 'discover']) {
    const { calls, deps, source } = fixture(i => i === 0 ? { rows: [aiRow] } : {});
    const result = await source.queryAnalytics(SITE, { ...aiInput, searchType, rowLimit: 1 });
    assert.deepEqual(result.rows, [aiRow]);
    assert.deepEqual(calls.map(b => [b.type, b.scope, b.startRow]), [[searchType, 'generativeAi', 0], [searchType, 'generativeAi', 1]]);
    calls.length = 0;
    const store = new DatasetStore();
    const report = await gscSearchAnalytics({ ...aiInput, searchType, sortBy: 'ctr' }, { ...deps, store, profileAlias: 'ai' });
    assert.equal(report.status, 'ok');
    assert.deepEqual(report.data.rows, [aiRow]);
    assert.equal(report.meta.provenance.scope, 'generativeAi');
    const dataset = store.page(report.meta.datasetId, 'ai');
    assert.deepEqual(dataset.columns, ['page', 'clicks', 'impressions', 'ctr']);
    assert.deepEqual(dataset.rows, [{ page: aiRow.keys[0], clicks: 3, impressions: 12, ctr: 0.25 }]);
  }
});

test('AI history limit, empty reports and default overall remain distinct', async () => {
  const { deps, calls } = fixture(() => ({}));
  const empty = await gscSearchAnalytics({ ...aiInput, startDate: '2026-04-01' }, deps);
  assert.deepEqual(empty.data.rows, []);
  assert.ok(empty.meta.warnings.some(w => w.code === 'AI_HISTORY_LIMIT'));
  for (const scope of [undefined, 'overall']) {
    const report = await gscSearchAnalytics({ ...aiInput, scope }, deps);
    assert.equal(report.meta.provenance.scope, 'overall');
    assert.equal(calls.at(-1).scope, scope);
  }
  const missing = fixture(() => ({ rows: [aiRow] }));
  const failed = await gscSearchAnalytics({ ...aiInput, scope: 'overall' }, missing.deps);
  assert.equal(failed.error.code, 'UPSTREAM_SCHEMA_CHANGED');
  assert.deepEqual(gscCapabilities(deps).data.searchAnalyticsScopes, ['overall', 'generativeAi']);
});

test('AI rejects incompatible reports, filters and position sorting before auth', async () => {
  const { calls, deps } = fixture();
  for (const change of [
    { scope: 'ai' }, { filters: [filter('date')] }, { searchType: 'news' }, { searchType: 'image' }, { searchType: 'video' }, { searchType: 'googleNews' },
    { sortBy: 'position' }, { dimensions: ['query'] }, { filters: [filter('query')] },
    { dimensions: ['brandedClassification'] }, { filters: [filter('searchAppearance')] },
    { dimensions: ['hour'], dataState: 'hourly_all' }, { searchType: 'discover', dimensions: ['device'] },
    { searchType: 'discover', filterLists: [list('device', 'MOBILE')] },
  ]) {
    const report = await gscSearchAnalytics({ ...aiInput, ...change }, deps);
    assert.equal(report.error.code, 'INVALID_ARGUMENT');
    assert.equal(report.meta.googleDataAttempts, 0);
  }
  assert.deepEqual(calls, []);
});

test('stdio advertises scope and rejects query-level AI requests before transport', { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  await withMcpClient({ name: 'ai-validation', env: { GSC_SITE_URLS: SITE } }, async (client, options) => {
    const { tools } = await client.listTools({}, options);
    const schema = tools.find(t => t.name === 'gsc_search_analytics').inputSchema;
    assert.deepEqual(schema.properties.scope.enum, ['overall', 'generativeAi']);
    const result = await client.callTool({ name: 'gsc_search_analytics', arguments: { ...aiInput, dimensions: ['query'] } }, undefined, options);
    const payload = JSON.parse(result.content[0].text);
    assert.equal(payload.error.code, 'INVALID_ARGUMENT');
    assert.equal(payload.meta.googleDataAttempts, 0);
    assert.equal(payload.meta.oauthAttempts, 0);
  });
});

test('platform properties retain exact identifiers and optional metadata within the allowlist', async () => {
  const { gscListSites } = await load('gsc/tools.js');
  const siteUrl = 'sc-creator-profile:tiktok.com/user/XyZ';
  const platform = { siteUrl, permissionLevel: 'siteOwner', platformProperty: { platform: 'tiktok', handle: '@example' } };
  const other = { siteUrl: 'sc-creator-profile:youtube.com/channel/UC123', permissionLevel: 'siteOwner', platformProperty: { platform: 'youtube' } };
  const urls = [];
  const deps = { provider, allowlist: [siteUrl], fetchImpl: async (url, init) => {
    urls.push(url);
    return Response.json(init.method === 'GET' ? { siteEntry: [platform, other] } : { rows: [aiRow] });
  } };
  assert.deepEqual((await gscListSites(deps)).data.sites, [platform]);
  assert.deepEqual((await gscListSites({ ...deps, allowlist: ['all'] })).data.sites, [platform, other]);
  assert.equal((await gscSearchAnalytics({ ...aiInput, siteUrl }, deps)).status, 'ok');
  assert.ok(urls.at(-1).endsWith('/sites/' + encodeURIComponent(siteUrl) + '/searchAnalytics/query'));
  const source = new FetchGscDataSource(provider, deps);
  await assert.rejects(source.queryAnalytics(other.siteUrl, aiInput), e => e.code === 'PROPERTY_NOT_ALLOWED');
  await assert.rejects(source.listSitemaps(siteUrl), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.inspectUrl(siteUrl, aiRow.keys[0]), e => e.code === 'INVALID_ARGUMENT');
  assert.equal(urls.length, 3);
});

test('googleapis forwards generativeAi and omits position even when a provider sends a placeholder', async () => {
  const bodies = [];
  const client = google.searchconsole({ version: 'v1', fetchImplementation: async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return Response.json({ rows: [{ ...aiRow, position: 0 }] });
  } });
  const params = { ...range, type: 'web', dimensions: ['page'], scope: 'generativeAi' };
  assert.deepEqual(await fetchAllRows(params, SITE, client), [aiRow]);
  assert.equal(bodies[0].scope, 'generativeAi');
  await assert.rejects(fetchAllRows({ ...params, dimensionFilterGroups: [{ filters: [filter('query')] }] }, SITE, client), e => e.code === 'INVALID_ARGUMENT');
  assert.equal(bodies.length, 1);
});

test('overall Discover and Google News accept actual unranked rows and reject sorting by position', async () => {
  for (const searchType of ['discover', 'googleNews']) {
    const { deps, calls } = fixture(() => ({ rows: [aiRow] }));
    const input = { ...aiInput, scope: 'overall', searchType };
    const report = await gscSearchAnalytics(input, deps);
    assert.deepEqual(report.data.rows, [aiRow]);
    const invalid = await gscSearchAnalytics({ ...input, sortBy: 'position' }, deps);
    assert.equal(invalid.error.code, 'INVALID_ARGUMENT');
    assert.equal(calls.length, 1);
  }
});

test('AI totals request an ungrouped row directly and keep overall validation unchanged', async () => {
  const { deps, calls } = fixture(() => ({ rows: [{ clicks: 4, impressions: 10, ctr: 0.4 }] }));
  const input = { ...aiInput, dimensions: [] };
  const report = await gscSearchAnalytics(input, deps);
  assert.deepEqual(report.data.rows, [{ keys: [], clicks: 4, impressions: 10, ctr: 0.4 }]);
  assert.deepEqual(calls[0].dimensions, []);
  assert.equal((await gscSearchAnalytics({ ...input, scope: undefined }, deps)).error.code, 'INVALID_ARGUMENT');
  assert.equal(calls.length, 1);
});

test('AI totals distinguish an aggregate from a top-row dataset without hiding history warnings', async () => {
  const { deps } = fixture(index => ({ rows: [{ ...(index && { keys: ['https://example.com/'] }), clicks: 0, impressions: 0, ctr: 0 }] }));
  const result = await gscSearchAnalytics({ ...aiInput, dimensions: [], startDate: '2026-05-01' }, deps);
  assert.equal(result.meta.coverage.sourceGuarantee, 'resource_response');
  assert.deepEqual(result.meta.warnings.map(w => w.code), ['AI_HISTORY_LIMIT']);
  assert.equal(result.data.rows.length, 1);
  const pages = await gscSearchAnalytics(aiInput, deps);
  assert.equal(pages.meta.coverage.sourceGuarantee, 'top_rows_not_exhaustive');
  assert.ok(pages.meta.warnings.some(w => w.code === 'SOURCE_NOT_EXHAUSTIVE'));
});

test('Discover and Google News overviews keep position absent across comparisons and timelines', async () => {
  for (const searchType of ['discover', 'googleNews']) {
    const { deps, calls, source } = fixture(i => ({ rows: [{ ...aiRow, keys: i === 2 ? [range.startDate] : [] }] }));
    const report = await gscPerformanceOverview({ ...range, siteUrl: SITE, searchType, includeComparison: true }, deps);
    assert.equal(report.status, 'ok');
    assert.deepEqual(report.data.totals, { clicks: 3, impressions: 12, ctr: 0.25, position: null });
    assert.equal(report.data.comparison.baselineTotals.position, null);
    assert.equal('position' in report.data.timeline[0], false);
    await assert.rejects(source.queryRankedAnalytics(SITE, { ...range, searchType, dimensions: ['page'] }), e => e.code === 'INVALID_ARGUMENT');
    assert.equal(calls.length, 3);
  }
});

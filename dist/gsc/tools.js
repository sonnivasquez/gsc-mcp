"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALERT_RULES_VERSION = exports.SUPPORTED_SEARCH_TYPES = exports.SUPPORTED_DIMENSIONS = exports.CANONICAL_TOOLS = void 0;
exports.gscCapabilities = gscCapabilities;
exports.gscListSites = gscListSites;
exports.gscSearchAnalytics = gscSearchAnalytics;
exports.gscInspectUrls = gscInspectUrls;
exports.gscListSitemaps = gscListSitemaps;
exports.gscGetDataset = gscGetDataset;
exports.gscPerformanceOverview = gscPerformanceOverview;
exports.gscComparePeriods = gscComparePeriods;
exports.gscPageQueries = gscPageQueries;
exports.gscQueryPages = gscQueryPages;
exports.gscFindOpportunities = gscFindOpportunities;
exports.gscDetectCannibalization = gscDetectCannibalization;
exports.gscAnalyzeSegments = gscAnalyzeSegments;
exports.gscExportDataset = gscExportDataset;
exports.gscAnalyzeTrafficDrop = gscAnalyzeTrafficDrop;
exports.gscContentDecay = gscContentDecay;
exports.gscCheckAlerts = gscCheckAlerts;
exports.gscContentCandidates = gscContentCandidates;
exports.gscContentRecommendations = gscContentRecommendations;
exports.gscMultiSiteOverview = gscMultiSiteOverview;
exports.gscGenerateReport = gscGenerateReport;
exports.gscVerifyClaim = gscVerifyClaim;
exports.gscCompareWebImage = gscCompareWebImage;
const catalog_js_1 = require("./catalog.js");
var catalog_js_2 = require("./catalog.js");
Object.defineProperty(exports, "CANONICAL_TOOLS", { enumerable: true, get: function () { return catalog_js_2.CANONICAL_TOOLS; } });
const auth_provider_js_1 = require("../auth-provider.js");
const auth_js_1 = require("../auth.js");
const doctor_js_1 = require("../doctor.js");
const profiles_js_1 = require("../profiles.js");
const budget_js_1 = require("./budget.js");
const client_js_1 = require("./client.js");
const envelope_js_1 = require("./envelope.js");
const errors_js_1 = require("./errors.js");
const analytics_rules_js_1 = require("./analytics-rules.js");
const datasets_js_1 = require("./datasets.js");
const periods_js_1 = require("./periods.js");
const opportunities_js_1 = require("./opportunities.js");
const cannibalization_js_1 = require("./cannibalization.js");
const segments_js_1 = require("./segments.js");
const export_js_1 = require("./export.js");
const profiles_js_2 = require("../profiles.js");
const compare_js_1 = require("./compare.js");
// One counter for the entire tool, including nested queries, retries and
// failures. A caller-supplied budget stays shared across composed tools.
async function runWithBudget(deps, run) {
    const budget = deps.budget ?? new budget_js_1.RequestBudget();
    try {
        const response = await run({ ...deps, provider: deps.provider ?? (0, auth_provider_js_1.getAuthProvider)(), budget });
        response.meta.oauthAttempts = budget.oauthAttemptsUsed;
        return response;
    }
    catch (err) {
        return (0, envelope_js_1.fail)(err, budget.attemptsUsed, budget.oauthAttemptsUsed);
    }
}
function source(deps) {
    const budget = deps.budget ?? new budget_js_1.RequestBudget();
    const allowlist = deps.allowlist !== undefined ? deps.allowlist : (0, profiles_js_1.getInstanceAllowlist)();
    const ds = new client_js_1.FetchGscDataSource(deps.provider ?? (0, auth_provider_js_1.getAuthProvider)(), {
        budget,
        fetchImpl: deps.fetchImpl,
        allowlist,
    });
    return { ds, budget, allowlist };
}
exports.SUPPORTED_DIMENSIONS = ["date", "page", "query", "country", "device", "hour", "searchAppearance", "brandedClassification"];
const WINDOW_SEARCH_TYPES = ["web", "image", "video", "news", "discover", "googleNews"];
exports.SUPPORTED_SEARCH_TYPES = [...WINDOW_SEARCH_TYPES, "webMultimodal"];
function gscCapabilities(deps = {}) {
    const allowlist = deps.allowlist !== undefined ? deps.allowlist : (0, profiles_js_1.getInstanceAllowlist)();
    const provider = deps.provider ?? (0, auth_provider_js_1.getAuthProvider)();
    const described = provider.describe();
    // Explicit allow-all stays exactly `["all"]` in the display: it covers
    // every current + future property and is distinct from an empty allowlist.
    const allowAll = (0, profiles_js_1.isAllowAllAllowlist)(allowlist);
    // The write trio is gated at execution by assertWriteEnabled (full scope
    // plus GSC_ENABLE_WRITE=1): probe that same gate here so capabilities
    // stops claiming them disabled on installs where they actually run.
    let writesDisabled = true;
    try {
        (0, auth_js_1.assertWriteEnabled)("capabilities probe");
        writesDisabled = false;
    }
    catch {
        writesDisabled = true;
    }
    return (0, envelope_js_1.ok)({
        version: doctor_js_1.CLI_VERSION,
        tools: catalog_js_1.CANONICAL_TOOLS,
        auth: described,
        activeProfileAlias: (0, profiles_js_1.getInstanceAlias)(),
        allowedSites: allowlist,
        limits: {
            resultLimitDefault: 50,
            resultLimitMax: 200,
            maxFetchRowsDefault: 5000,
            maxFetchRowsMax: 50000,
            inspectUrlsMax: 10,
            inspectConcurrency: 3,
            reportSitesMax: catalog_js_1.MAX_REPORT_SITES,
            imageDownloadsMax: catalog_js_1.MAX_IMAGE_DOWNLOADS,
            imageRowsPerPageMax: catalog_js_1.MAX_IMAGE_ROWS_PER_PAGE,
            dataAttemptsMax: 12,
            oauthRenewalsMax: budget_js_1.MAX_OAUTH_RENEWALS,
            responseBytesTarget: 48 * 1024,
        },
        supportedDimensions: exports.SUPPORTED_DIMENSIONS,
        supportedSearchTypes: exports.SUPPORTED_SEARCH_TYPES,
        searchAnalyticsScopes: analytics_rules_js_1.ANALYTICS_SCOPES,
        generativeAi: { searchTypes: analytics_rules_js_1.AI_SEARCH_TYPES, availableFrom: analytics_rules_js_1.AI_START_DATE, metrics: ["clicks", "impressions", "ctr"] },
        searchAnalyticsFilterListDimensions: analytics_rules_js_1.FILTER_LIST_DIMENSIONS,
        dataStates: ["final", "all", "hourly_all"],
        historyEnabled: process.env.GSC_HISTORY === "1",
        auditLimits: { deadlineMs: 60000, idleTtlMs: 900000, sessionsMax: 100, memoryBytesMax: 67108864, inspectUrlsMax: 10, crawlPagesDefault: 100, crawlPagesMax: 500 },
        disabledCapabilities: [
            ...(writesDisabled ? ["gsc_submit_url", "gsc_submit_batch", "gsc_submit_sitemap"] : []),
        ],
    }, { source: "local_status", fetchedAt: null }, {
        warnings: allowlist !== null && !allowAll && allowlist.length === 0
            ? [{ code: "NO_ALLOWLIST", message: "instance allowlist is empty: property tools will refuse every call" }]
            : [],
    });
}
// --- T02 gsc_list_sites ---
async function gscListSites(deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        const { ds, budget, allowlist } = source(context);
        const all = await ds.listSites();
        // The model only ever sees this instance's authorized properties.
        // Explicit allow-all (`["all"]`) returns every visible property with
        // no allowlist truncation; future properties are included automatically.
        const allowAll = (0, profiles_js_1.isAllowAllAllowlist)(allowlist);
        const sites = allowlist === null || allowAll ? all : all.filter((s) => allowlist.includes(s.siteUrl));
        return (0, envelope_js_1.ok)({ sites }, { source: "google_search_console", fetchedAt }, {
            attempts: budget.attemptsUsed,
            coverage: {
                sourceGuarantee: "resource_response",
                apiPaginationComplete: true,
                fetchedRows: all.length,
                returnedRows: sites.length,
                truncatedByProduct: sites.length < all.length,
                stoppedBecause: sites.length < all.length ? ["instance_allowlist"] : [],
            },
        });
    });
}
function threshold(name, value, max = Infinity) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > max)) {
        const range = Number.isFinite(max) ? `between 0 and ${max}` : "non-negative";
        throw new errors_js_1.GscError("INVALID_ARGUMENT", `${name} must be a finite number ${range}.`);
    }
}
function resultLimit(value = 50) {
    if (!Number.isInteger(value) || value < 1 || value > 200) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "resultLimit must be an integer between 1 and 200");
    }
    return value;
}
const FILTER_OPERATORS = new Set(["equals", "notEquals", "contains", "notContains", "includingRegex", "excludingRegex"]);
function validateFilters(filters) {
    if (filters !== undefined && !Array.isArray(filters)) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "filters must be an array.");
    }
    for (const f of filters ?? []) {
        if (!f || typeof f.dimension !== "string" || !f.dimension.trim() || !FILTER_OPERATORS.has(f.operator) ||
            typeof f.expression !== "string" || f.expression.length > 4096) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "Each filter needs a dimension, a supported operator and an expression of at most 4096 characters.");
        }
    }
}
function queryOptions(input) {
    if ("scope" in input && input.scope !== undefined) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "Use gsc_search_analytics for scope-specific queries.");
    }
    const searchType = input.searchType ?? "web";
    const dataState = input.dataState ?? "final";
    const maxFetchRows = input.maxFetchRows ?? 5000;
    if (!WINDOW_SEARCH_TYPES.includes(searchType)) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", `Unsupported searchType "${searchType}" for this analysis.`);
    }
    if (dataState !== "final" && dataState !== "all") {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", 'dataState must be "final" or "all"');
    }
    if (!Number.isInteger(maxFetchRows) || maxFetchRows < 1 || maxFetchRows > 50000) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "maxFetchRows must be an integer between 1 and 50000");
    }
    validateFilters(input.filters);
    return {
        searchType: searchType,
        dataState: dataState,
        maxFetchRows,
        filters: input.filters,
    };
}
function queryStats(...results) {
    return {
        truncated: results.some((r) => r.truncated),
        fetchedRows: results.reduce((n, r) => n + r.rows.length, 0),
    };
}
function analyticsCoverage(stats, returnedRows, limited = false) {
    return {
        sourceGuarantee: "top_rows_not_exhaustive",
        apiPaginationComplete: !stats.truncated,
        fetchedRows: stats.fetchedRows,
        returnedRows,
        truncatedByProduct: stats.truncated || limited,
        stoppedBecause: [...(stats.truncated ? ["maxFetchRows"] : []), ...(limited ? ["resultLimit"] : [])],
    };
}
// Settle every in-flight request before reporting the final attempt count.
async function parallelReads(reads) {
    const outcomes = await Promise.allSettled(reads);
    return outcomes.map((result) => {
        if (result.status === "rejected")
            throw result.reason;
        return result.value;
    });
}
function validatedQuery(input) {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    let startDate = input.startDate;
    let endDate = input.endDate;
    if ((startDate === undefined || endDate === undefined) && input.preset !== undefined) {
        const resolved = (0, periods_js_1.resolvePeriods)({ preset: input.preset });
        startDate = resolved.current.startDate;
        endDate = resolved.current.endDate;
    }
    if (startDate === undefined || endDate === undefined || !(0, periods_js_1.validDate)(startDate) || !(0, periods_js_1.validDate)(endDate)) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "startDate/endDate must be real calendar dates in YYYY-MM-DD (or pass a valid preset)");
    }
    if (startDate > endDate) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "startDate must not be after endDate");
    }
    if (!Array.isArray(input.dimensions) || (input.dimensions.length === 0 && input.scope !== "generativeAi")) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "dimensions must be a non-empty list");
    }
    for (const d of input.dimensions) {
        if (!exports.SUPPORTED_DIMENSIONS.includes(d)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", `dimension "${d}" is not supported (supported: ${exports.SUPPORTED_DIMENSIONS.join(", ")})`);
        }
    }
    const searchType = input.searchType ?? "web";
    if (!exports.SUPPORTED_SEARCH_TYPES.includes(searchType)) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", `searchType "${searchType}" is not supported`);
    }
    const dataState = input.dataState ?? "final";
    if (!["final", "all", "hourly_all"].includes(dataState))
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "invalid dataState");
    if (dataState === "hourly_all" && !input.dimensions.includes("hour"))
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "hourly_all requires the hour dimension");
    if (input.dimensions.includes("hour") && dataState !== "hourly_all")
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "hour requires hourly_all");
    if (new Set(input.dimensions).size !== input.dimensions.length)
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "duplicate dimensions");
    const sortBy = (input.sortBy ?? "clicks");
    if (!["clicks", "impressions", "ctr", "position"].includes(sortBy)) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "sortBy must be clicks, impressions, ctr or position");
    }
    const desc = (input.sortDirection ?? "desc") !== "asc";
    if (input.sortDirection !== undefined && input.sortDirection !== "asc" && input.sortDirection !== "desc") {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", 'sortDirection must be "asc" or "desc"');
    }
    const limit = input.resultLimit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "resultLimit must be an integer between 1 and 200");
    }
    const maxFetchRows = input.maxFetchRows ?? 5000;
    if (!Number.isInteger(maxFetchRows) || maxFetchRows < 1 || maxFetchRows > 50000) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "maxFetchRows must be an integer between 1 and 50000");
    }
    validateFilters(input.filters);
    (0, analytics_rules_js_1.assertSearchAnalyticsRules)(input);
    return {
        query: {
            startDate,
            endDate,
            dimensions: input.dimensions,
            filters: input.filters,
            filterLists: input.filterLists,
            scope: input.scope,
            searchType: searchType,
            dataState: dataState,
            aggregationType: input.aggregationType || undefined,
            maxFetchRows,
        },
        sortBy,
        desc,
        limit,
    };
}
function sortRows(rows, sortBy, desc) {
    const dir = desc ? -1 : 1;
    return [...rows].sort((a, b) => {
        // Unranked reports reject position sorting before transport.
        const diff = (a[sortBy] - b[sortBy]) * dir;
        if (diff !== 0)
            return diff;
        return a.keys.join("\u0000") < b.keys.join("\u0000") ? -1 : 1;
    });
}
function registerDataset(deps, query, rows) {
    const alias = deps.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
    const store = deps.store ?? datasets_js_1.datasets;
    const { dimensions } = query;
    const columns = [...dimensions, "clicks", "impressions", "ctr"];
    if ((0, analytics_rules_js_1.hasAveragePosition)(query))
        columns.push("position");
    const records = rows.map((r) => {
        const rec = {};
        dimensions.forEach((d, i) => {
            rec[d] = r.keys[i] ?? null;
        });
        rec.clicks = r.clicks;
        rec.impressions = r.impressions;
        rec.ctr = r.ctr;
        if (r.position !== undefined)
            rec.position = r.position;
        return rec;
    });
    const created = store.create(alias, columns, records);
    return { datasetId: created.id, datasetExpiresAt: created.expiresAt };
}
async function gscSearchAnalytics(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    const budget = deps.budget ?? new budget_js_1.RequestBudget();
    const context = { ...deps, budget };
    let ds;
    try {
        const { query, sortBy, desc, limit } = validatedQuery(input);
        ds = source(context).ds;
        const result = await ds.queryAnalytics(input.siteUrl, query);
        const sorted = sortRows(result.rows, sortBy, desc);
        const returned = sorted.slice(0, limit);
        const aggregate = query.dimensions.length === 0;
        const coverage = {
            sourceGuarantee: aggregate ? "resource_response" : "top_rows_not_exhaustive",
            apiPaginationComplete: !result.truncated,
            fetchedRows: result.rows.length,
            returnedRows: returned.length,
            truncatedByProduct: result.truncated || result.rows.length > limit,
            stoppedBecause: result.truncated ? ["maxFetchRows"] : [],
            sortAppliedTo: "retrieved_dataset",
        };
        const sourceDetails = { fetchedRows: result.rows.length, returnedRows: returned.length, sortedWithin: "retrieved_dataset" };
        const sourceWarning = {
            code: "SOURCE_NOT_EXHAUSTIVE",
            message: "Rows describe what GSC returned for this query, not every search the site could receive.",
            details: sourceDetails,
        };
        return (0, envelope_js_1.ok)({ rows: returned, responseAggregationType: "by_row", upstreamAggregationType: result.upstreamAggregationType, metadata: result.metadata, dimensions: query.dimensions }, {
            source: "google_search_console",
            fetchedAt,
            siteUrl: input.siteUrl,
            period: { startDate: query.startDate, endDate: query.endDate },
            searchType: query.searchType,
            scope: query.scope ?? "overall",
            responseAggregationType: result.upstreamAggregationType,
            dataState: query.dataState,
        }, {
            coverage,
            attempts: ds.dataAttemptsUsed,
            oauthAttempts: budget.oauthAttemptsUsed,
            ...registerDataset(context, query, sorted),
            warnings: [
                ...(aggregate ? [] : [sourceWarning]),
                ...(query.scope === "generativeAi" && query.startDate < analytics_rules_js_1.AI_START_DATE
                    ? [{ code: "AI_HISTORY_LIMIT", message: `Generative AI data is available only from ${analytics_rules_js_1.AI_START_DATE}. Earlier dates have no coverage.` }] : []),
                ...(result.metadata ? [{ code: "PROVISIONAL_DATA", message: "Data at or after the incomplete date/hour may change; timestamps retain provider offsets.", details: result.metadata }] : []),
            ],
            shrink: (data) => {
                if (data.rows.length <= 1)
                    return null;
                const smaller = data.rows.slice(0, Math.ceil(data.rows.length / 2));
                coverage.returnedRows = smaller.length;
                sourceDetails.returnedRows = smaller.length;
                coverage.truncatedByProduct = true;
                return { ...data, rows: smaller };
            },
        });
    }
    catch (err) {
        return (0, envelope_js_1.fail)(err, ds?.dataAttemptsUsed ?? 0, budget.oauthAttemptsUsed);
    }
}
async function inspectOne(ds, siteUrl, url, languageCode) {
    try {
        const result = await ds.inspectUrl(siteUrl, url, languageCode);
        return { url, status: "ok", result };
    }
    catch (err) {
        if (err instanceof errors_js_1.GscError) {
            return { url, status: "error", error: {
                    code: err.code, message: err.message, retryable: err.retryable, suggestedAction: err.suggestedAction,
                } };
        }
        return { url, status: "error", error: { code: "UPSTREAM_ERROR", message: "Inspection failed.", retryable: false } };
    }
}
async function gscInspectUrls(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        if (!Array.isArray(input.urls) || input.urls.length < 1 || input.urls.length > 10) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "urls must hold between 1 and 10 URLs");
        }
        const { ds, budget } = source(context);
        const unique = [...new Set(input.urls)];
        const byUrl = new Map();
        let next = 0;
        const workers = Array.from({ length: Math.min(3, unique.length) }, async () => {
            while (next < unique.length) {
                const url = unique[next++];
                byUrl.set(url, await inspectOne(ds, input.siteUrl, url, input.languageCode));
            }
        });
        await Promise.all(workers);
        const results = input.urls.map(url => byUrl.get(url));
        const failed = results.filter((r) => r.status === "error").length;
        const envelope = (0, envelope_js_1.ok)({ results }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed,
            coverage: {
                sourceGuarantee: "resource_response",
                apiPaginationComplete: true,
                fetchedRows: [...byUrl.values()].filter(r => r.status === "ok").length,
                returnedRows: results.length,
                truncatedByProduct: false,
                stoppedBecause: [],
            },
            warnings: failed > 0
                ? [{ code: "PARTIAL", message: `${failed} of ${results.length} inspections failed; successes are preserved` }]
                : [],
        });
        if (failed === results.length) {
            envelope.status = "error";
            envelope.error = results[0].error;
            envelope.meta.warnings = [];
        }
        return envelope;
    });
}
// --- T09 gsc_list_sitemaps ---
async function gscListSitemaps(siteUrl, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof siteUrl !== "string" || siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const { ds, budget } = source(context);
        const sitemaps = await ds.listSitemaps(siteUrl);
        return (0, envelope_js_1.ok)({ sitemaps }, { source: "google_search_console", fetchedAt, siteUrl }, {
            attempts: budget.attemptsUsed,
            coverage: {
                sourceGuarantee: "resource_response",
                apiPaginationComplete: true,
                fetchedRows: sitemaps.length,
                returnedRows: sitemaps.length,
                truncatedByProduct: false,
                stoppedBecause: [],
            },
        });
    });
}
async function gscGetDataset(input, deps = {}) {
    try {
        if (typeof input.datasetId !== "string" || input.datasetId.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "datasetId is required");
        }
        const alias = deps.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
        const store = deps.store ?? datasets_js_1.datasets;
        const readPage = (limit) => store.page(input.datasetId, alias, {
            cursor: input.cursor,
            limit,
            columns: input.columns,
        });
        const page = readPage(input.limit);
        const coverage = {
            sourceGuarantee: "resource_response",
            apiPaginationComplete: null,
            fetchedRows: page.totalRows,
            returnedRows: page.rows.length,
            truncatedByProduct: false,
            stoppedBecause: [],
        };
        return (0, envelope_js_1.ok)(page, { source: "local_dataset", fetchedAt: null }, {
            coverage,
            datasetId: page.datasetId,
            datasetExpiresAt: page.expiresAt,
            shrink: (data) => {
                if (data.rows.length <= 1)
                    return null;
                // Regenerate the cursor at the actual end of the shorter page.
                const smaller = readPage(Math.ceil(data.rows.length / 2));
                coverage.returnedRows = smaller.rows.length;
                coverage.truncatedByProduct = true;
                coverage.stoppedBecause = ["responseBytes"];
                return smaller;
            },
        });
    }
    catch (err) {
        return (0, envelope_js_1.fail)(err);
    }
}
function periodFor({ preset, startDate, endDate }, baseline) {
    return { preset, startDate, endDate, baseline };
}
function periodWarnings(win, aggregate = false) {
    const warnings = win.periods.warnings.map(message => ({ code: "PERIOD_NOTE", message }));
    if (!aggregate)
        return warnings;
    const missingPeriods = [];
    if (!win.current.length)
        missingPeriods.push("current");
    if (win.baseline?.length === 0)
        missingPeriods.push("baseline");
    if (missingPeriods.length) {
        warnings.push({
            code: "NO_OBSERVATIONS",
            message: `No aggregate row for ${missingPeriods.join(" and ")}. Empty totals cannot establish traffic or change.`,
            details: { missingPeriods },
        });
    }
    return warnings;
}
const REPORT_PAGE_REUSE = Symbol("reportPageReuse");
const RECOMMENDATION_QUERY_REUSE = Symbol("recommendationQueryReuse");
function periodSpecKey(period) {
    return JSON.stringify([period.preset, period.startDate, period.endDate, period.baseline]);
}
// Keep the 1.3.1 raw analytics shape. Only the comparison layer needs
// a nullable rank to distinguish an absent observation from a zero.
async function observedAnalytics(ds, siteUrl, query) {
    if ((0, analytics_rules_js_1.hasAveragePosition)(query))
        return ds.queryRankedAnalytics(siteUrl, query);
    const result = await ds.queryAnalytics(siteUrl, query);
    return { ...result, rows: result.rows.map(row => ({ ...row, position: row.position ?? null })) };
}
async function queryForRecommendations(ds, siteUrl, query, deps) {
    const reuse = deps[RECOMMENDATION_QUERY_REUSE];
    if (!reuse || query.dimensions.length !== 1 || query.dimensions[0] !== "query") {
        return observedAnalytics(ds, siteUrl, query);
    }
    const key = JSON.stringify([
        siteUrl, query.startDate, query.endDate, query.dimensions, query.filters ?? [],
        query.searchType ?? "web", query.dataState ?? "final", query.maxFetchRows ?? 5000, query.rowLimit ?? 25000,
    ]);
    if (reuse.requestKey === key && reuse.result)
        return reuse.result;
    const result = await observedAnalytics(ds, siteUrl, query);
    reuse.requestKey = key;
    reuse.result = result;
    return result;
}
async function fetchWindows(siteUrl, dimensions, period, common, deps) {
    const reuse = deps[REPORT_PAGE_REUSE];
    const canReuse = dimensions.length === 1 && dimensions[0] === "page" && reuse?.periodSpecKey === periodSpecKey(period);
    const periods = canReuse && reuse ? (reuse.periods ??= (0, periods_js_1.resolvePeriods)(period)) : (0, periods_js_1.resolvePeriods)(period);
    const base = { dimensions, ...queryOptions(common) };
    const requestKey = canReuse ? JSON.stringify([
        siteUrl, dimensions, periods.current, periods.baseline, base.filters ?? [], base.searchType, base.dataState, base.maxFetchRows,
    ]) : null;
    if (requestKey !== null && reuse?.requestKey === requestKey && reuse.windows)
        return reuse.windows;
    const { ds, budget } = source(deps);
    const fetchedAt = new Date().toISOString();
    const current = await queryForRecommendations(ds, siteUrl, { ...base, ...periods.current }, deps);
    const baseline = periods.baseline === null ? null : await observedAnalytics(ds, siteUrl, { ...base, ...periods.baseline });
    const windows = {
        current: current.rows, baseline: baseline?.rows ?? null, periods, budget, fetchedAt,
        ...queryStats(...(baseline ? [current, baseline] : [current])),
    };
    if (requestKey !== null && reuse) {
        reuse.requestKey = requestKey;
        reuse.windows = windows;
    }
    return windows;
}
// A window can contain a genuine all-zero observation. Only the presence
// of both aggregate rows establishes whether differences are measurable.
function aggregateChanges(current, baseline, changeObserved) {
    if (changeObserved)
        return { changeObserved, ...(0, compare_js_1.compareCounts)(current, baseline) };
    return { changeObserved, deltaClicks: null, deltaClicksPct: null, deltaImpressions: null, deltaImpressionsPct: null };
}
async function gscPerformanceOverview(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const wantComparison = input.includeComparison ?? false;
        const baseline = wantComparison ? (input.baseline ?? "previous_period") : undefined;
        const { budget } = context;
        const totalsWin = await fetchWindows(input.siteUrl, [], periodFor(input, baseline), input, context);
        const totalsRow = totalsWin.current[0] ?? { keys: [], clicks: 0, impressions: 0, ctr: 0, position: 0 };
        const totalsOut = {
            clicks: totalsRow.clicks,
            impressions: totalsRow.impressions,
            ctr: totalsRow.impressions > 0 ? totalsRow.clicks / totalsRow.impressions : null,
            position: totalsRow.impressions > 0 ? totalsRow.position : null,
        };
        const stats = { truncated: totalsWin.truncated, fetchedRows: totalsWin.fetchedRows };
        let timeline;
        if (input.includeTimeline ?? true) {
            const timeWin = await fetchWindows(input.siteUrl, ["date"], periodFor(input), input, context);
            timeline = timeWin.current.map(({ position, ...row }) => position === null ? row : { ...row, position });
            stats.truncated ||= timeWin.truncated;
            stats.fetchedRows += timeWin.fetchedRows;
        }
        const sources = [
            { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl, period: totalsWin.periods.current, searchType: input.searchType ?? "web", dataState: input.dataState ?? "final" },
        ];
        const warnings = periodWarnings(totalsWin, true);
        let comparison = null;
        if (wantComparison && totalsWin.baseline !== null && totalsWin.periods.baseline !== null) {
            const changeObserved = totalsWin.current.length > 0 && totalsWin.baseline.length > 0;
            const baseRow = (0, compare_js_1.sumTotals)(totalsWin.baseline);
            comparison = {
                ...aggregateChanges(totalsOut, baseRow, changeObserved),
                baselineTotals: baseRow,
                baselinePeriod: totalsWin.periods.baseline,
            };
            sources.push({ source: "google_search_console", fetchedAt, siteUrl: input.siteUrl, period: totalsWin.periods.baseline, searchType: input.searchType ?? "web", dataState: input.dataState ?? "final" });
        }
        return (0, envelope_js_1.ok)({ totals: totalsOut, timeline, comparison, period: totalsWin.periods.current, resolution: totalsWin.periods.resolution }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed,
            sources,
            coverage: {
                ...analyticsCoverage(stats, stats.fetchedRows),
                sourceGuarantee: "resource_response",
            },
            warnings,
        });
    });
}
async function gscComparePeriods(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        if (!["page", "query", "country", "device", "none"].includes(input.dimension)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "dimension must be page, query, country, device or none");
        }
        const orderBy = input.orderBy ?? "deltaClicks";
        if (!["deltaClicks", "deltaImpressions", "deltaCtrPp", "positionImprovement"].includes(orderBy)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "orderBy must be deltaClicks, deltaImpressions, deltaCtrPp or positionImprovement");
        }
        const direction = input.sortDirection ?? "asc";
        if (direction !== "asc" && direction !== "desc") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'sortDirection must be "asc" or "desc"');
        }
        const limit = resultLimit(input.resultLimit);
        const baseline = input.baseline ?? "previous_period";
        const dims = input.dimension === "none" ? [] : [input.dimension];
        const win = await fetchWindows(input.siteUrl, dims, periodFor(input, baseline), input, context);
        if (win.baseline === null || win.periods.baseline === null) {
            throw new errors_js_1.GscError("INSUFFICIENT_DATA", "comparison needs a baseline period");
        }
        const sources = [
            { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl, period: win.periods.current },
            { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl, period: win.periods.baseline },
        ];
        const warnings = periodWarnings(win, input.dimension === "none");
        if (input.dimension === "none") {
            const cur = (0, compare_js_1.sumTotals)(win.current);
            const base = (0, compare_js_1.sumTotals)(win.baseline);
            const changeObserved = win.current.length > 0 && win.baseline.length > 0;
            return (0, envelope_js_1.ok)({
                current: cur, baseline: base, ...aggregateChanges(cur, base, changeObserved),
            }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
                attempts: win.budget.attemptsUsed,
                coverage: analyticsCoverage(win, win.fetchedRows),
                sources,
                warnings,
            });
        }
        const cmp = (0, compare_js_1.comparePeriods)(win.current, win.baseline, orderBy, direction);
        const data = {
            compared: cmp.compared.slice(0, limit),
            comparedTotal: cmp.compared.length,
            notObservedInCurrent: cmp.notObservedInCurrent.slice(0, limit),
            notObservedInCurrentTotal: cmp.notObservedInCurrent.length,
            notObservedInBaseline: cmp.notObservedInBaseline.slice(0, limit),
            notObservedInBaselineTotal: cmp.notObservedInBaseline.length,
        };
        const alias = context.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
        const store = context.store ?? datasets_js_1.datasets;
        const dsColumns = [input.dimension, "observation", "deltaClicks", "deltaClicksPct", "deltaCtrPp", "deltaPosition"];
        const additionalColumns = [
            "currentClicks", "currentImpressions", "currentCtr", "currentPosition",
            "baselineClicks", "baselineImpressions", "baselineCtr", "baselinePosition",
            "deltaImpressions", "deltaImpressionsPct", "positionImprovement", "deltaClicksPctReason", "deltaImpressionsPctReason",
        ];
        const stored = store.create(alias, dsColumns, cmp.compared.map((r) => ({
            [input.dimension]: r.key,
            observation: r.observation,
            deltaClicks: r.deltaClicks,
            deltaClicksPct: r.deltaClicksPct,
            deltaCtrPp: r.deltaCtrPp,
            deltaPosition: r.deltaPosition,
            currentClicks: r.current.clicks, currentImpressions: r.current.impressions,
            currentCtr: r.current.ctr, currentPosition: r.current.position,
            baselineClicks: r.baseline.clicks, baselineImpressions: r.baseline.impressions,
            baselineCtr: r.baseline.ctr, baselinePosition: r.baseline.position,
            deltaImpressions: r.deltaImpressions, deltaImpressionsPct: r.deltaImpressionsPct,
            positionImprovement: r.positionImprovement,
            deltaClicksPctReason: r.deltaClicksPctReason ?? null,
            deltaImpressionsPctReason: r.deltaImpressionsPctReason ?? null,
        })), Date.now(), { additionalColumns });
        // Keep the existing matched-only dataset. Make truncated unmatched
        // blocks recoverable without evicting that dataset in the same call.
        const registerMissing = (page) => {
            if (page.notObservedDatasetId || (cmp.notObservedInCurrent.length <= page.notObservedInCurrent.length &&
                cmp.notObservedInBaseline.length <= page.notObservedInBaseline.length))
                return;
            const absent = [...cmp.notObservedInCurrent, ...cmp.notObservedInBaseline];
            const additional = store.create(alias, [input.dimension, "observation", "clicks", "impressions", "ctr", "position"], absent.map(row => ({
                [input.dimension]: row.key, observation: row.observation, ...(row.current ?? row.baseline),
            })), Date.now(), { reservedBytes: stored.byteSize });
            page.notObservedDatasetId = additional.id;
            page.notObservedDatasetExpiresAt = additional.expiresAt;
        };
        registerMissing(data);
        const rowCount = (page) => page.compared.length + page.notObservedInCurrent.length + page.notObservedInBaseline.length;
        const coverage = analyticsCoverage(win, rowCount(data), [cmp.compared, cmp.notObservedInCurrent, cmp.notObservedInBaseline].some(rows => rows.length > limit));
        coverage.sortAppliedTo = "retrieved_dataset";
        return (0, envelope_js_1.ok)(data, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: win.budget.attemptsUsed,
            sources,
            datasetId: stored.id,
            datasetExpiresAt: stored.expiresAt,
            coverage,
            shrink: page => {
                const halve = (rows) => rows.slice(0, Math.ceil(rows.length / 2));
                const smaller = {
                    ...page, compared: halve(page.compared), notObservedInCurrent: halve(page.notObservedInCurrent),
                    notObservedInBaseline: halve(page.notObservedInBaseline),
                };
                if (rowCount(smaller) === rowCount(page))
                    return null;
                registerMissing(smaller);
                coverage.returnedRows = rowCount(smaller);
                coverage.truncatedByProduct = true;
                if (!coverage.stoppedBecause.includes("responseSize"))
                    coverage.stoppedBecause.push("responseSize");
                return smaller;
            },
            warnings: [...warnings, { code: "SOURCE_NOT_EXHAUSTIVE", message: "Keys absent from a top-N slice are not observed, not zero." }],
        });
    });
}
async function gscPageQueries(input, deps = {}) {
    try {
        if (typeof input.pageUrl !== "string" || input.pageUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "pageUrl is required: the exact page URL");
        }
        const periods = (0, periods_js_1.resolvePeriods)(input);
        return gscSearchAnalytics({
            siteUrl: input.siteUrl, searchType: input.searchType, dataState: input.dataState,
            resultLimit: input.resultLimit, maxFetchRows: input.maxFetchRows,
            startDate: periods.current.startDate,
            endDate: periods.current.endDate,
            dimensions: ["query"],
            filters: [...(input.filters ?? []), { dimension: "page", operator: "equals", expression: input.pageUrl }],
        }, deps);
    }
    catch (err) {
        return (0, envelope_js_1.fail)(err);
    }
}
async function gscQueryPages(input, deps = {}) {
    try {
        if (input.searchType === "webMultimodal") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'searchType "webMultimodal" is not supported by gsc_query_pages', {
                suggestedAction: 'Use gsc_search_analytics with searchType "webMultimodal" and a supported grouping.',
            });
        }
        if (typeof input.query !== "string" || input.query.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "query is required: the exact query string");
        }
        const periods = (0, periods_js_1.resolvePeriods)(input);
        return gscSearchAnalytics({
            siteUrl: input.siteUrl, searchType: input.searchType, dataState: input.dataState,
            resultLimit: input.resultLimit, maxFetchRows: input.maxFetchRows,
            startDate: periods.current.startDate,
            endDate: periods.current.endDate,
            dimensions: ["page"],
            filters: [...(input.filters ?? []), { dimension: "query", operator: "equals", expression: input.query }],
        }, deps);
    }
    catch (err) {
        return (0, envelope_js_1.fail)(err);
    }
}
// --- T11 gsc_find_opportunities ---
async function readDeclineWindows(ds, siteUrl, period, base, { windowDays = 28, minBaseClicks, minDeclinePct }) {
    if (!Number.isInteger(windowDays) || windowDays < 7 || windowDays > 90) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "windowDays must be an integer between 7 and 90");
    }
    threshold("minBaseClicks", minBaseClicks);
    threshold("minDeclinePct", minDeclinePct, 100);
    const end = (0, periods_js_1.resolvePeriods)(period).current.endDate;
    const recent = { startDate: (0, periods_js_1.shiftDays)({ startDate: end, endDate: end }, 1 - windowDays).startDate, endDate: end };
    const middle = (0, periods_js_1.shiftDays)(recent, -windowDays);
    const oldest = (0, periods_js_1.shiftDays)(recent, -2 * windowDays);
    // The rule consumes newest first. The dated output is chronological.
    const results = await parallelReads([recent, middle, oldest].map(range => observedAnalytics(ds, siteUrl, { ...base, ...range })));
    const result = (0, opportunities_js_1.declining)([results[0].rows, results[1].rows, results[2].rows], { windowDays, minBaseClicks, minDeclinePct });
    return { results, result, windows: [oldest, middle, recent] };
}
async function gscFindOpportunities(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        const kinds = ["low_ctr", "striking_distance", "declining", "ctr_benchmark", "low_clicks"];
        if (!kinds.includes(input.kind)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", `kind must be ${kinds.join(", ")}`);
        }
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const dimension = input.dimension ?? "query";
        if (dimension !== "query" && dimension !== "page") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'dimension must be "query" or "page"');
        }
        const { ds, budget } = source(context);
        const limit = resultLimit(input.resultLimit);
        const base = { dimensions: [dimension], ...queryOptions(input) };
        threshold("minImpressions", input.minImpressions);
        threshold("minPosition", input.minPosition);
        threshold("maxPosition", input.maxPosition);
        threshold("maxClicks", input.maxClicks);
        threshold("maxCtr", input.maxCtr, 1);
        threshold("targetCtr", input.targetCtr, 1);
        if (input.minPosition !== undefined && input.maxPosition !== undefined && input.minPosition > input.maxPosition) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "minPosition must not exceed maxPosition.");
        }
        for (const point of input.benchmarkCurve ?? []) {
            threshold("maxPosition", point.maxPosition);
            threshold("expectedCtr", point.expectedCtr, 1);
        }
        if (input.kind === "declining") {
            const { results, result } = await readDeclineWindows(ds, input.siteUrl, input, base, input);
            return (0, envelope_js_1.ok)({ ...result, candidates: result.candidates.slice(0, limit) }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
                attempts: budget.attemptsUsed,
                coverage: analyticsCoverage(queryStats(...results), Math.min(limit, result.candidates.length), result.candidates.length > limit),
                warnings: [{ code: "HEURISTIC", message: `rule ${result.ruleVersion}: ${result.limitation}` }],
            });
        }
        const periods = (0, periods_js_1.resolvePeriods)(input);
        const queried = await queryForRecommendations(ds, input.siteUrl, { ...base, startDate: periods.current.startDate, endDate: periods.current.endDate }, context);
        const result = (0, opportunities_js_1.findOpportunities)(input.kind, queried.rows, {
            minImpressions: input.minImpressions,
            minPosition: input.minPosition,
            maxPosition: input.maxPosition,
            maxCtr: input.maxCtr,
            targetCtr: input.targetCtr,
            maxClicks: input.maxClicks,
            curve: input.benchmarkCurve,
        });
        return (0, envelope_js_1.ok)({ ...result, candidates: result.candidates.slice(0, limit) }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed,
            coverage: {
                ...analyticsCoverage(queryStats(queried), Math.min(limit, result.candidates.length), result.candidates.length > limit),
                sortAppliedTo: "retrieved_dataset",
            },
            warnings: [{ code: "HEURISTIC", message: `rule ${result.ruleVersion}: ${result.limitation}` }],
        });
    });
}
async function gscDetectCannibalization(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const limit = resultLimit(input.resultLimit);
        if (input.minPages !== undefined && (!Number.isSafeInteger(input.minPages) || input.minPages < 2)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "minPages must be an integer of at least 2.");
        }
        threshold("minSharePct", input.minSharePct, 100);
        threshold("minImpressionsPerPage", input.minImpressionsPerPage);
        const win = await fetchWindows(input.siteUrl, ["query", "page"], periodFor(input), input, context);
        const all = (0, cannibalization_js_1.detectCannibalization)(win.current, {
            minPages: input.minPages,
            minImpressionsPerPage: input.minImpressionsPerPage,
            minSharePct: input.minSharePct,
        });
        const temporalWarnings = [];
        if (input.includeTimeline) {
            const cap = input.timelineQueryLimit ?? 5, minDaily = input.minDailyImpressions ?? 10;
            if (!Number.isInteger(cap) || cap < 1 || cap > 10 || !Number.isInteger(minDaily) || minDaily < 1)
                throw new errors_js_1.GscError("INVALID_ARGUMENT", "timelineQueryLimit must be 1..10 and minDailyImpressions a positive integer");
            const { ds } = source(context);
            for (const candidate of all.slice(0, limit)) {
                candidate.temporalAnalysisStatus = "pending";
                candidate.temporalPendingReason = "query_limit";
            }
            for (const candidate of all.slice(0, Math.min(cap, limit))) {
                try {
                    const result = await ds.queryRankedAnalytics(input.siteUrl, { ...win.periods.current, dimensions: ["date", "page"], filters: [...(input.filters ?? []), { dimension: "query", operator: "equals", expression: candidate.query }], searchType: (input.searchType ?? "web"), dataState: (input.dataState ?? "final"), maxFetchRows: input.maxFetchRows });
                    candidate.temporalPendingReason = undefined;
                    candidate.temporal = (0, cannibalization_js_1.temporalEvidence)(result.rows, minDaily);
                    candidate.temporalAnalysisStatus = candidate.temporal.status;
                    candidate.temporalCoverage = { fetchedRows: result.rows.length, truncated: result.truncated };
                    if (result.truncated)
                        temporalWarnings.push({ code: "PARTIAL", message: "Temporal rows truncated; evidence covers retrieved rows only" });
                }
                catch (err) {
                    if (err instanceof errors_js_1.GscError && err.code === "REQUEST_BUDGET_EXCEEDED") {
                        for (const remaining of all.slice(0, Math.min(cap, limit)))
                            if (remaining.temporalAnalysisStatus === "pending")
                                remaining.temporalPendingReason = "request_budget";
                        temporalWarnings.push({ code: "PARTIAL", message: "Temporal budget exhausted; remaining candidates pending" });
                        break;
                    }
                    candidate.temporalAnalysisStatus = "error";
                    candidate.temporalError = err instanceof errors_js_1.GscError ? err.code : "UPSTREAM_ERROR";
                    temporalWarnings.push({ code: "PARTIAL", message: "A temporal query failed; aggregate candidates preserved" });
                }
            }
            temporalWarnings.push({ code: "TEMPORAL_NOTE", message: "Same-day coexistence is not the same SERP or proof of harm; missing dates are not zeros" });
            // Base64 keeps each stored fragment safe even after JSON escaping by the MCP SDK.
            // Each candidate is independently reconstructable; indices refer to the full sorted list.
            const rows = all.flatMap((candidate, index) => {
                const encoded = Buffer.from(JSON.stringify(candidate), "utf8").toString("base64");
                const parts = Math.max(1, Math.ceil(encoded.length / 8000));
                return Array.from({ length: parts }, (_, part) => ({ index, part, parts, evidenceBase64: encoded.slice(part * 8000, (part + 1) * 8000) }));
            });
            const stored = (context.store ?? datasets_js_1.datasets).create(context.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)", ["index", "part", "parts", "evidenceBase64"], rows);
            const data = { candidates: all.slice(0, limit), candidatesTotal: all.length, ruleVersion: cannibalization_js_1.CANNIBALIZATION_RULE_VERSION, evidencePreview: { storedCandidates: all.length, encoding: "base64 UTF-8 JSON", instructions: "Use gsc_get_dataset; group rows by index, concatenate evidenceBase64 by part, base64-decode and JSON.parse each candidate." } };
            // Source rows are query/page observations. Each subsequent timeline
            // has separate temporalCoverage on its candidate.
            const coverage = analyticsCoverage(win, data.candidates.length, all.length > limit);
            const { stoppedBecause } = coverage;
            if (all.some((candidate) => candidate.temporalPendingReason === "query_limit"))
                stoppedBecause.push("timeline_query_limit");
            if (all.some((candidate) => candidate.temporalPendingReason === "request_budget"))
                stoppedBecause.push("request_budget");
            coverage.truncatedByProduct ||= stoppedBecause.length > 0;
            const envelope = (0, envelope_js_1.ok)(data, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, { attempts: win.budget.attemptsUsed, warnings: [{ code: "HEURISTIC", message: "candidates for editorial review, never an order to consolidate; temporal overlap unknown without a timeline" }, ...temporalWarnings], datasetId: stored.id, datasetExpiresAt: stored.expiresAt, coverage });
            // Measure the actual SDK text wrapper, including pretty printing and escaping.
            const bytes = () => Buffer.byteLength(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(envelope, null, 2) }] }), "utf8");
            if (bytes() > 48 * 1024) {
                envelope.meta.warnings = envelope.meta.warnings.filter((w) => w.code !== "SIZE_TRIMMED");
                envelope.meta.warnings.push({ code: "PREVIEW_TRIMMED", message: "Candidate preview shortened; complete retrieved candidate evidence is in the dataset." });
                coverage.stoppedBecause.push("response_bytes");
                coverage.truncatedByProduct = true;
                while (data.candidates.length && bytes() > 48 * 1024) {
                    data.candidates.pop();
                    coverage.returnedRows = data.candidates.length;
                }
                if (bytes() > 48 * 1024)
                    throw new errors_js_1.GscError("INVALID_ARGUMENT", "response metadata exceeds the size limit; narrow the request");
            }
            return envelope;
        }
        return (0, envelope_js_1.ok)({ candidates: all.slice(0, limit), candidatesTotal: all.length, ruleVersion: cannibalization_js_1.CANNIBALIZATION_RULE_VERSION }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: win.budget.attemptsUsed,
            coverage: analyticsCoverage(win, Math.min(all.length, limit), all.length > limit),
            warnings: [{ code: "HEURISTIC", message: "candidates for editorial review, never an order to consolidate; temporal overlap unknown without a timeline" }],
        });
    });
}
async function gscAnalyzeSegments(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        if (!Array.isArray(input.segments) || input.segments.length < 1 || input.segments.length > 10) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "segments must hold between 1 and 10 definitions");
        }
        for (const s of input.segments) {
            if (typeof s.id !== "string" || s.id === "" || typeof s.label !== "string" || s.label === "") {
                throw new errors_js_1.GscError("INVALID_ARGUMENT", "every segment needs a non-empty id and label");
            }
        }
        const limit = resultLimit(input.resultLimit);
        const dimensions = ["query", "page"];
        if (input.segments.some((s) => s.country))
            dimensions.push("country");
        if (input.segments.some((s) => s.device))
            dimensions.push("device");
        const win = await fetchWindows(input.siteUrl, dimensions, periodFor(input), input, context);
        const analysis = (0, segments_js_1.analyzeSegments)(win.current, dimensions, input.segments);
        const segments = analysis.segments.slice(0, limit);
        return (0, envelope_js_1.ok)({ ...analysis, segments, ruleVersion: segments_js_1.SEGMENTS_RULE_VERSION }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: win.budget.attemptsUsed,
            coverage: analyticsCoverage(win, segments.length, analysis.segments.length > limit),
            warnings: analysis.warnings.map((message) => ({ code: "SEGMENT_NOTE", message })),
        });
    });
}
async function gscExportDataset(input, deps = {}) {
    try {
        (0, export_js_1.assertExportsEnabled)();
        if (typeof input.datasetId !== "string" || input.datasetId.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "datasetId is required");
        }
        const alias = deps.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
        const store = deps.store ?? datasets_js_1.datasets;
        const full = store.page(input.datasetId, alias, { limit: 200 });
        const all = full.rows;
        let cursor = full.nextCursor;
        while (cursor !== null) {
            const p = store.page(input.datasetId, alias, { cursor, limit: 200 });
            all.push(...p.rows);
            cursor = p.nextCursor;
        }
        const result = (0, export_js_1.exportDataset)((0, profiles_js_2.dataDir)(), input.name ?? "dataset", input.format, full.columns, all, {
            datasetId: input.datasetId,
            columns: full.columns,
            totalRows: full.totalRows,
            exportedAt: new Date().toISOString(),
        });
        return (0, envelope_js_1.ok)({ export: result }, { source: "local_dataset", fetchedAt: null }, {});
    }
    catch (err) {
        return (0, envelope_js_1.fail)(err);
    }
}
const DROP_MISSING_EVIDENCE = [
    "indexation status of affected pages (gsc_inspect_urls with explicit URLs)",
    "SERP competitor or layout changes (no data source in this server)",
    "site changes and deploys in the window (outside GSC)",
];
function analyzeDrop(key, cur, base, row) {
    const signals = [];
    const hypotheses = [];
    if (row.deltaPosition !== null && row.deltaPosition > 2) {
        signals.push(`average position worsened by ${row.deltaPosition.toFixed(1)} places`);
        hypotheses.push("Ranking loss could contribute to the click drop. The cause is unknown from GSC alone.");
    }
    else {
        const baseCtr = row.baseline?.ctr ?? 0;
        const relCtr = baseCtr > 0 && row.current ? (row.current.ctr - baseCtr) / baseCtr : 0;
        if (relCtr < -0.3 || (relCtr < 0 && (row.deltaImpressions ?? 0) >= 0)) {
            signals.push(`CTR fell by ${(-100 * relCtr).toFixed(1)}% relative to the baseline`);
            hypotheses.push("Changes in titles or search features could affect CTR. Verify them separately.");
        }
        else if (row.deltaImpressions !== null && row.deltaImpressions < 0) {
            signals.push(`impressions fell by ${-row.deltaImpressions}`);
            hypotheses.push("lower search demand is one hypothesis among others, not a finding");
        }
        else {
            signals.push(`clicks fell by ${base - cur}`);
            hypotheses.push("The observed metrics do not establish a cause.");
        }
    }
    return {
        key,
        currentClicks: cur,
        baselineClicks: base,
        deltaClicks: cur - base,
        observedSignals: signals,
        hypotheses,
        missingEvidence: DROP_MISSING_EVIDENCE,
    };
}
async function gscAnalyzeTrafficDrop(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const dimension = input.dimension ?? "page";
        if (dimension !== "page" && dimension !== "query") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'dimension must be "page" or "query"');
        }
        const minAbsLoss = input.minAbsLoss ?? 10;
        if (!Number.isFinite(minAbsLoss) || minAbsLoss < 0) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "minAbsLoss must be a finite non-negative number.");
        }
        const limit = resultLimit(input.resultLimit);
        const baseline = input.baseline ?? "previous_period";
        const win = await fetchWindows(input.siteUrl, [dimension], periodFor(input, baseline), input, context);
        if (win.baseline === null || win.periods.baseline === null) {
            throw new errors_js_1.GscError("INSUFFICIENT_DATA", "traffic-drop analysis needs a baseline period");
        }
        const cmp = (0, compare_js_1.comparePeriods)(win.current, win.baseline, "deltaClicks", "asc");
        const observedDrops = cmp.compared.filter((r) => (r.deltaClicks ?? 0) < 0 && (r.deltaClicks ?? 0) <= -minAbsLoss);
        const drops = observedDrops.slice(0, limit)
            .map((r) => analyzeDrop(r.key, r.current?.clicks ?? 0, r.baseline?.clicks ?? 0, r));
        const missing = cmp.notObservedInCurrent.filter((r) => (r.baseline?.clicks ?? 0) > 5);
        const vanished = missing.slice(0, limit)
            .map((r) => ({
            key: r.key,
            observation: r.observation,
            // Preserve the numeric legacy scenario, but mark its assumption explicitly.
            assumesZeroCurrentClicks: true,
            currentClicks: 0,
            baselineClicks: r.baseline?.clicks ?? 0,
            deltaClicks: -(r.baseline?.clicks ?? 0),
            observedSignals: [`${dimension} not observed in the current window`],
            hypotheses: ["loss of visibility is one hypothesis; desindexation needs inspection evidence"],
            missingEvidence: DROP_MISSING_EVIDENCE,
        }));
        return (0, envelope_js_1.ok)({
            drops, dropsTotal: observedDrops.length,
            vanished, vanishedTotal: missing.length,
            baselinePeriod: win.periods.baseline,
        }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: win.budget.attemptsUsed,
            sources: [
                { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl, period: win.periods.current },
                { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl, period: win.periods.baseline },
            ],
            coverage: analyticsCoverage(win, drops.length + vanished.length, observedDrops.length > limit || missing.length > limit),
            warnings: [
                ...periodWarnings(win),
                { code: "NO_CAUSALITY", message: "Hypotheses require independent evidence." },
                ...(vanished.length ? [{ code: "NOT_OBSERVED", message: "For vanished keys, currentClicks and deltaClicks assume zero for compatibility. Actual clicks and change are unknown." }] : []),
            ],
        });
    });
}
async function gscContentDecay(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (input.searchType === "webMultimodal") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'searchType "webMultimodal" is not supported by gsc_content_decay', {
                suggestedAction: 'Use gsc_search_analytics with searchType "webMultimodal" for each period.',
            });
        }
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const dimension = input.dimension ?? "page";
        if (dimension !== "page" && dimension !== "query") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'dimension must be "page" or "query"');
        }
        const limit = resultLimit(input.resultLimit);
        const { ds, budget } = source(context);
        const base = { dimensions: [dimension], ...queryOptions(input) };
        const { results, result, windows } = await readDeclineWindows(ds, input.siteUrl, periodFor(input), base, {
            windowDays: input.windowDays,
            minBaseClicks: input.minBaseClicks ?? (base.searchType === "image" ? 5 : 50),
            minDeclinePct: input.minDeclinePct,
        });
        const alias = context.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
        const store = context.store ?? datasets_js_1.datasets;
        const stored = store.create(alias, [dimension, "clicks", "trend"], result.candidates.map((c) => ({ [dimension]: c.key, clicks: c.clicks, trend: c.reason })));
        return (0, envelope_js_1.ok)({ candidates: result.candidates.slice(0, limit), candidatesTotal: result.candidates.length, windows, ruleVersion: result.ruleVersion }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed,
            datasetId: stored.id,
            datasetExpiresAt: stored.expiresAt,
            coverage: analyticsCoverage(queryStats(...results), Math.min(limit, result.candidates.length), result.candidates.length > limit),
            warnings: [{ code: "HEURISTIC", message: `rule ${result.ruleVersion}: ${result.limitation}` }],
        });
    });
}
// --- T17 gsc_check_alerts ---
exports.ALERT_RULES_VERSION = "t17.1";
async function gscCheckAlerts(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const dimension = input.dimension ?? "page";
        if (dimension !== "page" && dimension !== "query") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'dimension must be "page" or "query"');
        }
        const minClickLoss = input.minClickLoss ?? 50;
        const ctrDropPpMin = input.ctrDropPpMin ?? 5;
        const positionWorseByMin = input.positionWorseByMin ?? 3;
        const disappearedMinClicks = input.disappearedMinClicks ?? 5;
        threshold("minClickLoss", minClickLoss);
        threshold("ctrDropPpMin", ctrDropPpMin, 100);
        threshold("positionWorseByMin", positionWorseByMin);
        threshold("disappearedMinClicks", disappearedMinClicks);
        const limit = resultLimit(input.resultLimit);
        const baseline = input.baseline ?? "previous_period";
        const win = await fetchWindows(input.siteUrl, [dimension], periodFor(input, baseline), input, context);
        if (win.baseline === null || win.periods.baseline === null) {
            throw new errors_js_1.GscError("INSUFFICIENT_DATA", "alerts need a baseline period");
        }
        const stamp = win.periods.current.startDate;
        const alerts = [];
        const cmp = (0, compare_js_1.comparePeriods)(win.current, win.baseline, "deltaClicks", "asc");
        for (const r of cmp.compared) {
            const loss = -(r.deltaClicks ?? 0);
            if (loss > 0 && loss >= minClickLoss) {
                alerts.push({ id: `click_loss:${r.key}:${stamp}`, severity: "warning", rule: "click_loss", entity: r.key, evidence: { deltaClicks: r.deltaClicks, currentClicks: r.current?.clicks ?? null }, suggestedCheck: "run gsc_analyze_traffic_drop for signals" });
            }
            if (r.deltaCtrPp !== null && r.deltaCtrPp < 0 && r.deltaCtrPp <= -ctrDropPpMin) {
                alerts.push({ id: `ctr_drop:${r.key}:${stamp}`, severity: "info", rule: "ctr_drop", entity: r.key, evidence: { deltaCtrPp: r.deltaCtrPp }, suggestedCheck: "review titles for the affected pages" });
            }
            if (r.deltaPosition !== null && r.deltaPosition > 0 && r.deltaPosition >= positionWorseByMin) {
                alerts.push({ id: `position_drop:${r.key}:${stamp}`, severity: "info", rule: "position_drop", entity: r.key, evidence: { deltaPosition: r.deltaPosition }, suggestedCheck: "run gsc_analyze_traffic_drop for signals" });
            }
        }
        for (const r of cmp.notObservedInCurrent) {
            const prior = r.baseline?.clicks ?? 0;
            if (prior >= disappearedMinClicks) {
                alerts.push({ id: `not_observed:${r.key}:${stamp}`, severity: prior >= 100 ? "critical" : "warning", rule: "not_observed", entity: r.key, evidence: { baselineClicks: prior }, suggestedCheck: "inspect explicit URLs; absence is not confirmed desindexation" });
            }
        }
        const shown = alerts.slice(0, limit);
        return (0, envelope_js_1.ok)({ alerts: shown, alertsTotal: alerts.length, ruleVersion: exports.ALERT_RULES_VERSION }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: win.budget.attemptsUsed,
            coverage: analyticsCoverage(win, shown.length, alerts.length > limit),
            warnings: [
                { code: "ON_DEMAND", message: "Evaluation on demand with fixed rule versions, not continuous monitoring." },
                ...periodWarnings(win),
            ],
        });
    });
}
async function gscContentCandidates(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const minImpressions = input.minImpressions ?? 50;
        const minPosition = input.minPosition ?? 20;
        threshold("minImpressions", minImpressions);
        threshold("minPosition", minPosition);
        const limit = resultLimit(input.resultLimit);
        const maxExpand = input.maxExpand ?? 5;
        if (!Number.isInteger(maxExpand) || maxExpand < 1 || maxExpand > 20) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "maxExpand must be an integer between 1 and 20");
        }
        const win = await fetchWindows(input.siteUrl, ["query"], periodFor(input), input, context);
        const queries = win.current
            .filter((r) => r.position !== null && r.impressions >= minImpressions && r.position >= minPosition)
            .sort((a, b) => b.impressions - a.impressions);
        const { ds, budget } = source(context);
        const candidates = [];
        const stats = { truncated: win.truncated, fetchedRows: win.fetchedRows };
        const warnings = [{ code: "CANDIDATE", message: "A query at position 25 may already have content. Review it before creating a page." }];
        let stoppedBy;
        const common = queryOptions(input);
        const selected = queries.slice(0, Math.min(limit, maxExpand));
        for (const q of selected) {
            let pages;
            try {
                pages = await ds.queryRankedAnalytics(input.siteUrl, {
                    ...common,
                    ...win.periods.current,
                    dimensions: ["page"],
                    filters: [...(input.filters ?? []), { dimension: "query", operator: "equals", expression: q.keys[0] }],
                    maxFetchRows: Math.min(common.maxFetchRows, 50),
                });
            }
            catch (err) {
                // Keep completed expansions, but never mask cancellation or an invalid session.
                if (!candidates.length || !(err instanceof errors_js_1.GscError) || err.code === "CANCELLED" || err.code.startsWith("AUTH_"))
                    throw err;
                stoppedBy = err.code === "REQUEST_BUDGET_EXCEEDED" ? "requestBudget" : "expansionFailed";
                warnings.push({
                    code: "PARTIAL",
                    message: stoppedBy === "requestBudget"
                        ? "The request budget ran out before every selected query could be expanded."
                        : "A page lookup failed. Only completed queries are included.",
                    details: { code: err.code, completed: candidates.length, selected: selected.length },
                });
                break;
            }
            stats.truncated ||= pages.truncated;
            stats.fetchedRows += pages.rows.length;
            candidates.push({
                query: q.keys[0],
                clicks: q.clicks,
                impressions: q.impressions,
                position: q.position,
                observedPages: pages.rows.map((p) => p.keys[0]),
                contentPresence: "unknown",
                reason: "observed demand at weak average position; existing content not audited",
            });
        }
        const coverage = analyticsCoverage(stats, candidates.length, limit < queries.length && limit <= maxExpand);
        if (maxExpand < queries.length && maxExpand < limit)
            coverage.stoppedBecause.push("maxExpand");
        if (stoppedBy)
            coverage.stoppedBecause.push(stoppedBy);
        coverage.truncatedByProduct ||= candidates.length < queries.length;
        return (0, envelope_js_1.ok)({ candidates, candidatesTotal: queries.length }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed, coverage, warnings,
        });
    });
}
// A failed source is different from a successful query with no rows.
// Keep the existing successful sections and note which source was missing.
function trackSources(kind) {
    const warnings = [];
    let firstError;
    let successes = 0;
    function record(name, env) {
        if (env.status === "error") {
            firstError ??= env.error;
            warnings.push({ code: kind + "_UNAVAILABLE", message: name + " unavailable.", details: { code: env.error?.code } });
            return;
        }
        successes++;
        for (const note of env.meta.warnings) {
            if (["PARTIAL", "SOURCE_LIMIT", "NO_OBSERVATIONS", "PERIOD_NOTE"].includes(note.code)) {
                warnings.push({ ...note, message: name + " — " + note.message });
            }
        }
    }
    function finish() {
        if (!successes && firstError) {
            throw new errors_js_1.GscError(firstError.code, firstError.message, {
                retryable: firstError.retryable, suggestedAction: firstError.suggestedAction,
            });
        }
        return warnings;
    }
    return { record, finish };
}
async function gscContentRecommendations(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const categories = input.categories ?? ["update", "create", "consolidate"];
        for (const c of categories) {
            if (!["update", "create", "consolidate"].includes(c)) {
                throw new errors_js_1.GscError("INVALID_ARGUMENT", "categories must subset update, create, consolidate");
            }
        }
        const maxRecommendations = resultLimit(input.maxRecommendations ?? input.resultLimit ?? 20);
        const sources = trackSources("CATEGORY");
        const { budget } = context;
        const shared = { ...context };
        if (categories.includes("update") && categories.includes("create"))
            shared[RECOMMENDATION_QUERY_REUSE] = {};
        const alias = context.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
        const store = context.store ?? datasets_js_1.datasets;
        const recs = [];
        const register = (columns, rows) => store.create(alias, columns, rows).id;
        if (categories.includes("update")) {
            const opp = await gscFindOpportunities({ ...input, kind: "striking_distance", resultLimit: 10 }, shared);
            sources.record("update", opp);
            if (opp.data !== null) {
                const data = opp.data;
                const id = register(["query", "impressions", "position"], data.candidates.map((c) => ({ query: c.key, impressions: c.impressions, position: c.position })));
                data.candidates.forEach((c, i) => recs.push({
                    actionCandidate: "update",
                    entity: c.key,
                    reason: `striking-distance query at position ${c.position} with ${c.impressions} impressions`,
                    priority: i + 1,
                    evidence: [id],
                    checksBeforeAction: ["review search intent and current content before editing"],
                }));
            }
        }
        if (categories.includes("create")) {
            const gaps = await gscContentCandidates({ ...input, minPosition: 20, maxExpand: 5 }, shared);
            sources.record("create", gaps);
            if (gaps.data !== null) {
                const data = gaps.data;
                const id = register(["query", "impressions"], data.candidates.map((c) => ({ query: c.query, impressions: c.impressions })));
                data.candidates.forEach((c, i) => recs.push({
                    actionCandidate: "create",
                    entity: c.query,
                    reason: `observed demand with weak coverage (${c.observedPages.length} observed pages)`,
                    priority: 100 + i,
                    evidence: [id],
                    checksBeforeAction: ["verify no existing content already targets this query"],
                }));
            }
        }
        if (categories.includes("consolidate")) {
            const cann = await gscDetectCannibalization({ ...input }, shared);
            sources.record("consolidate", cann);
            if (cann.data !== null) {
                const data = cann.data;
                const id = register(["query", "pages"], data.candidates.slice(0, 10).map((c) => ({ query: c.query, pages: c.pages.map((p) => p.page).join(", ") })));
                data.candidates.slice(0, 10).forEach((c, i) => recs.push({
                    actionCandidate: "consolidate",
                    entity: c.query,
                    reason: `${c.pages.length} observed pages share this query; candidate for intent review`,
                    priority: 200 + i,
                    evidence: [id],
                    checksBeforeAction: ["compare intents and canonicals before any merge or redirect"],
                }));
            }
        }
        recs.sort((a, b) => a.priority - b.priority);
        const shown = recs.slice(0, maxRecommendations);
        return (0, envelope_js_1.ok)({ recommendations: shown, recommendationsTotal: recs.length }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed,
            warnings: [{ code: "CANDIDATE", message: "Actions are candidates with recoverable evidence, never automatic edits." }, ...sources.finish()],
        });
    });
}
async function gscMultiSiteOverview(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (!Array.isArray(input.sites) || input.sites.length < 1 || input.sites.length > 5) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "sites must hold between 1 and 5 explicit properties");
        }
        const { budget } = context;
        const uniqueSites = [...new Set(input.sites)];
        const siteWarnings = new Map();
        const bySite = new Map();
        let next = 0;
        const workers = Array.from({ length: Math.min(3, uniqueSites.length) }, async () => {
            while (next < uniqueSites.length) {
                const i = next++;
                const siteUrl = uniqueSites[i];
                try {
                    const over = await gscPerformanceOverview({
                        siteUrl,
                        ...periodFor(input, input.baseline),
                        searchType: input.searchType,
                        dataState: input.dataState,
                        includeTimeline: false,
                        includeComparison: input.includeComparison ?? false,
                        filters: input.filters,
                        maxFetchRows: input.maxFetchRows,
                    }, context);
                    bySite.set(siteUrl, { status: over.status, data: over.data, error: over.error ?? null });
                    siteWarnings.set(siteUrl, over.meta.warnings);
                }
                catch (err) {
                    bySite.set(siteUrl, { status: "error", data: null, error: (0, envelope_js_1.fail)(err).error });
                }
            }
        });
        await Promise.all(workers);
        const results = input.sites.map((siteUrl) => ({ siteUrl, ...bySite.get(siteUrl) }));
        results.sort((a, b) => a.siteUrl === b.siteUrl ? 0 : a.siteUrl < b.siteUrl ? -1 : 1);
        const failed = results.filter((r) => r.status !== "ok").length;
        const warnings = uniqueSites.flatMap(siteUrl => (siteWarnings.get(siteUrl) ?? []).map(note => ({
            ...note, details: { ...note.details, siteUrl },
        })));
        if (failed)
            warnings.push({ code: "PARTIAL", message: `${failed} of ${results.length} properties failed; successes preserved` });
        const envelope = (0, envelope_js_1.ok)({ sites: results }, { source: "google_search_console", fetchedAt }, {
            attempts: budget.attemptsUsed, warnings,
        });
        if (failed === results.length) {
            envelope.status = "error";
            envelope.error = results[0].error ?? undefined;
            envelope.meta.warnings = [];
        }
        return envelope;
    });
}
const REPORT_SECTIONS = ["summary", "movers", "opportunities", "images", "alerts", "limitations"];
async function reportForSite(siteUrl, input, sections, context, record) {
    const period = periodFor(input, input.baseline ?? "previous_period");
    const query = { siteUrl, ...period, ...queryOptions({ ...input, siteUrl }) };
    const shared = { ...context };
    if (sections.includes("movers") && sections.includes("alerts")) {
        shared[REPORT_PAGE_REUSE] = { periodSpecKey: periodSpecKey(period) };
    }
    const parts = [`# Performance report: ${(0, export_js_1.markdownText)(siteUrl)}`, ""];
    const notes = new Set();
    function collect(section, env) {
        record(section, env);
        for (const warning of env.meta.warnings) {
            if (warning.code === "PERIOD_NOTE" || warning.code === "SOURCE_LIMIT")
                notes.add(warning.message);
        }
    }
    if (sections.includes("summary")) {
        const over = await gscPerformanceOverview({ ...query, includeTimeline: false }, shared);
        collect("Summary", over);
        const t = over.data?.totals;
        const noRows = over.meta.warnings.some((warning) => warning.code === "NO_OBSERVATIONS");
        parts.push("## Summary", noRows ? "No observations for this period." :
            t ? `Clicks ${t.clicks}, impressions ${t.impressions}.` : "Summary unavailable.", "");
    }
    if (sections.includes("movers")) {
        const cmp = await gscComparePeriods({ ...query, dimension: "page", resultLimit: 5 }, shared);
        collect("Movers", cmp);
        const d = cmp.data !== null && "compared" in cmp.data ? cmp.data : null;
        parts.push("## Movers", ...(d ? d.compared.map((r) => `- ${(0, export_js_1.markdownText)(r.key)}: ${r.deltaClicks ?? "?"} clicks`) : ["Movers unavailable."]), "");
    }
    if (sections.includes("opportunities")) {
        const opp = await gscFindOpportunities({ ...query, kind: "striking_distance", resultLimit: 5 }, shared);
        collect("Opportunities", opp);
        parts.push("## Opportunities", ...(opp.data?.candidates.map((c) => `- ${(0, export_js_1.markdownText)(c.key)}`) ?? ["Opportunities unavailable."]), "");
    }
    if (sections.includes("images")) {
        const img = await gscFindOpportunities({ ...query, kind: "low_clicks", searchType: "image", resultLimit: 5 }, shared);
        collect("Images", img);
        parts.push("## Images", ...(img.data?.candidates.map((c) => `- ${(0, export_js_1.markdownText)(c.key)}`) ?? ["Images unavailable."]), "");
    }
    if (sections.includes("alerts")) {
        const al = await gscCheckAlerts({ ...query, dimension: "page", resultLimit: 5 }, shared);
        collect("Alerts", al);
        parts.push("## Alerts", ...(al.data?.alerts.map((a) => `- [${a.severity}] ${(0, export_js_1.markdownText)(a.entity)}`) ?? ["Alerts unavailable."]), "");
    }
    if (sections.includes("limitations")) {
        parts.push("## Limitations", "Rows describe retrieved GSC data, not all searches. Positions are impression-weighted averages.", "");
    }
    for (const note of notes)
        parts.push((0, export_js_1.markdownText)(note), "");
    return parts.join("\n");
}
async function gscGenerateReport(input, deps = {}) {
    return runWithBudget(deps, async (context) => {
        if (input.save === true)
            (0, export_js_1.assertExportsEnabled)();
        const sites = [...new Set(input.sites?.length ? input.sites : [input.siteUrl ?? ""])];
        const sections = input.sections ?? [...REPORT_SECTIONS];
        for (const s of sections) {
            if (!REPORT_SECTIONS.includes(s)) {
                throw new errors_js_1.GscError("INVALID_ARGUMENT", `sections must subset ${REPORT_SECTIONS.join(", ")}`);
            }
        }
        const allowed = context.allowlist !== undefined ? context.allowlist : (0, profiles_js_1.getInstanceAllowlist)();
        for (const site of sites) {
            if (typeof site !== "string" || !site.trim())
                throw new errors_js_1.GscError("INVALID_ARGUMENT", "An explicit property is required.");
            if (allowed !== null && !(0, profiles_js_1.isAllowAllAllowlist)(allowed) && !allowed.includes(site)) {
                throw (0, errors_js_1.propertyNotAllowed)(site, allowed.length);
            }
        }
        const sources = [];
        const status = trackSources("SECTION");
        const reports = [];
        for (const site of sites.slice(0, catalog_js_1.MAX_REPORT_SITES)) {
            const report = await reportForSite(site, input, sections, context, (section, env) => {
                status.record(sites.length > 1 ? site + " " + section : section, env);
                if (env.status === "error")
                    return;
                const { servedAt: _servedAt, ...provenance } = env.meta.provenance;
                sources.push(...(env.meta.sources ?? [provenance]));
            });
            reports.push(report);
        }
        const warnings = status.finish();
        const omittedSites = sites.length - reports.length;
        if (omittedSites > 0) {
            const message = `Report limited to ${catalog_js_1.MAX_REPORT_SITES} properties. Request the ${omittedSites} additional ${omittedSites === 1 ? "property" : "properties"} in a separate call.`;
            warnings.push({ code: "PARTIAL", message, details: { omittedSites } });
            reports.push(`> ${message}\n`);
        }
        const content = reports.join("\n");
        const provenance = { source: "local_dataset", fetchedAt: null };
        const options = { attempts: context.budget.attemptsUsed, sources, warnings };
        const report = input.save === true ? { content, savedTo: (0, export_js_1.exportReport)((0, profiles_js_2.dataDir)(), content).path } : { content };
        const response = (0, envelope_js_1.ok)(report, provenance, options);
        if (!response.meta.warnings.some(warning => warning.code === "SIZE_TRIMMED"))
            return response;
        // Each chunk fits in a single dataset row even after JSON escaping.
        // Use Unicode code points so pagination cannot separate a surrogate pair.
        const rows = Array.from(content.matchAll(/.{1,4096}/gsu), ([markdown], index) => ({ part: index + 1, markdown }));
        const alias = context.profileAlias ?? (0, profiles_js_1.getInstanceAlias)() ?? "default(env)";
        const stored = (context.store ?? datasets_js_1.datasets).create(alias, ["part", "markdown"], rows);
        const instructions = "Read the complete report with gsc_get_dataset using meta.datasetId. Concatenate the markdown fields in part order.";
        const preview = content.slice(0, Math.max(0, content.lastIndexOf("\n", 4096)));
        return (0, envelope_js_1.ok)({
            ...report, content: preview + "\n\n> " + instructions, contentTruncated: true,
        }, provenance, {
            ...options, datasetId: stored.id, datasetExpiresAt: stored.expiresAt,
            warnings: [...warnings, { code: "SIZE_TRIMMED", message: instructions }],
        });
    });
}
const CLAIM_METRICS = ["clicks", "impressions", "ctr", "position", "deltaClicks"];
async function gscVerifyClaim(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (!CLAIM_METRICS.includes(input.metric)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", `metric must be ${CLAIM_METRICS.join(", ")}`);
        }
        if (typeof input.value !== "number" || !Number.isFinite(input.value)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "value must be a finite number");
        }
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required");
        }
        const tolAbs = input.toleranceAbs ?? 0;
        const tolRel = input.toleranceRel ?? 0;
        if (![tolAbs, tolRel].every((value) => Number.isFinite(value) && value >= 0)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "Tolerances must be finite non-negative numbers.");
        }
        const win = await fetchWindows(input.siteUrl, [], periodFor(input, input.compareWithBaseline ? "previous_period" : undefined), { siteUrl: input.siteUrl, searchType: input.searchType, dataState: input.dataState, filters: input.filters }, context);
        const unverifiable = (reason) => (0, envelope_js_1.ok)({ verification: { verdict: "unverifiable", reason } }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, { attempts: win.budget.attemptsUsed });
        if (!win.current.length)
            return unverifiable("no comparable observations in scope");
        const current = (0, compare_js_1.sumTotals)(win.current);
        let observed;
        if (input.metric === "deltaClicks") {
            if (!win.baseline?.length)
                return unverifiable("delta needs observations in a baseline period");
            observed = current.clicks - (0, compare_js_1.sumTotals)(win.baseline).clicks;
        }
        else {
            observed = current[input.metric];
        }
        if (observed === null)
            return unverifiable("no comparable observations in scope");
        const diff = Math.abs(observed - input.value);
        const rel = input.value !== 0 ? diff / Math.abs(input.value) : (diff === 0 ? 0 : Infinity);
        const verified = diff <= tolAbs || rel <= tolRel;
        return (0, envelope_js_1.ok)({
            verification: {
                verdict: verified ? "verified" : "contradicted",
                observed,
                expected: input.value,
                difference: observed - input.value,
                toleranceAbs: tolAbs,
                toleranceRel: tolRel,
            },
        }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: win.budget.attemptsUsed,
        });
    });
}
async function gscCompareWebImage(input, deps = {}) {
    const fetchedAt = new Date().toISOString();
    return runWithBudget(deps, async (context) => {
        if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
        }
        const dimension = input.dimension ?? "query";
        if (dimension !== "query" && dimension !== "page") {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", 'dimension must be "query" or "page"');
        }
        const limit = resultLimit(input.resultLimit);
        const { budget } = context;
        const period = periodFor(input);
        const [web, image] = await parallelReads([
            fetchWindows(input.siteUrl, [dimension], period, { ...input, searchType: "web" }, context),
            fetchWindows(input.siteUrl, [dimension], period, { ...input, searchType: "image" }, context),
        ]);
        const keyOf = (keys) => keys.join(" ");
        const webMap = new Map(web.current.map((r) => [keyOf(r.keys), r]));
        const imgMap = new Map(image.current.map((r) => [keyOf(r.keys), r]));
        const keys = [...new Set([...webMap.keys(), ...imgMap.keys()])];
        const rows = keys.map((key) => {
            const w = webMap.get(key) ?? null;
            const m = imgMap.get(key) ?? null;
            const ratio = w && m && w.impressions > 0 ? m.impressions / w.impressions : null;
            return {
                key,
                web: w ? { clicks: w.clicks, impressions: w.impressions, ctr: w.ctr, position: w.position } : null,
                image: m ? { clicks: m.clicks, impressions: m.impressions, ctr: m.ctr, position: m.position } : null,
                imageVsWebImpressionsRatio: ratio,
            };
        }).sort((a, b) => (b.image?.impressions ?? 0) - (a.image?.impressions ?? 0));
        return (0, envelope_js_1.ok)({ rows: rows.slice(0, limit), rowsTotal: rows.length }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
            attempts: budget.attemptsUsed,
            coverage: {
                ...analyticsCoverage({ truncated: web.truncated || image.truncated, fetchedRows: web.fetchedRows + image.fetchedRows }, Math.min(limit, rows.length), rows.length > limit),
                sortAppliedTo: "retrieved_dataset",
            },
            warnings: [{ code: "SURFACES", message: "Web and image are separate universes: no unique-audience sums, no cross-surface CTR transfer." }],
        });
    });
}

import { CANONICAL_TOOLS, MAX_IMAGE_DOWNLOADS, MAX_IMAGE_ROWS_PER_PAGE, MAX_REPORT_SITES } from "./catalog.js";
export { CANONICAL_TOOLS } from "./catalog.js";
export type { CapabilityKind, CapabilityInfo } from "./catalog.js";
import { getAuthProvider } from "../auth-provider.js";
import type { AuthProvider } from "../auth-provider.js";
import { assertWriteEnabled } from "../auth.js";
import { CLI_VERSION } from "../doctor.js";
import { getInstanceAlias, getInstanceAllowlist, isAllowAllAllowlist } from "../profiles.js";
import { MAX_OAUTH_RENEWALS, RequestBudget } from "./budget.js";
import { FetchGscDataSource } from "./client.js";
import type { AnalyticsQuery, AnalyticsRow, PerformanceRow, ObservedRow, ObservedResult, SearchType } from "./client.js";
import { fail, ok } from "./envelope.js";
import type { Coverage, Provenance, ToolEnvelope, Warning } from "./envelope.js";
import { GscError, propertyNotAllowed } from "./errors.js";
import { AI_SEARCH_TYPES, AI_START_DATE, ANALYTICS_SCOPES, assertSearchAnalyticsRules, hasAveragePosition, FILTER_LIST_DIMENSIONS, type AnalyticsFilterList, type AnalyticsScope } from "./analytics-rules.js";
import { datasets } from "./datasets.js";
import type { DatasetStore } from "./datasets.js";
import { resolvePeriods, shiftDays, validDate } from "./periods.js";
import type { DateRange, ResolvedPeriods } from "./periods.js";
import { declining, findOpportunities, type DecliningOpts } from "./opportunities.js";
import type { OpportunityResult } from "./opportunities.js";
import { detectCannibalization, temporalEvidence, CANNIBALIZATION_RULE_VERSION } from "./cannibalization.js";
import { analyzeSegments, SEGMENTS_RULE_VERSION } from "./segments.js";
import { assertExportsEnabled, exportDataset, exportReport, markdownText } from "./export.js";
import { dataDir } from "../profiles.js";
import { compareCounts, comparePeriods, sumTotals } from "./compare.js";
import type { CompareOrder, ComparedRow, Totals } from "./compare.js";
import type { CannibalizationCandidate } from "./cannibalization.js";
export interface ToolDeps {
  provider?: AuthProvider;
  fetchImpl?: typeof fetch;
  budget?: RequestBudget;
  allowlist?: string[] | null;
  profileAlias?: string;
  store?: DatasetStore;
}

// --- T01 gsc_capabilities ---

export interface CompareTotalsData {
  changeObserved?: boolean;
  current: Totals;
  baseline: Totals;
  deltaClicks: number | null;
  deltaClicksPct: number | null;
  deltaClicksPctReason?: "ZERO_BASELINE";
  deltaImpressions: number | null;
  deltaImpressionsPct?: number | null;
  deltaImpressionsPctReason?: "ZERO_BASELINE";
}

export interface CompareDimensionalData<Position extends number | null = number> {
  compared: ComparedRow<Position>[];
  comparedTotal: number;
  notObservedInCurrent: ComparedRow<Position>[];
  notObservedInCurrentTotal: number;
  notObservedInBaseline: ComparedRow<Position>[];
  notObservedInBaselineTotal: number;
  notObservedDatasetId?: string;
  notObservedDatasetExpiresAt?: string;
}

export interface CannibalizationData<Position extends number | null = number> {
  candidates: CannibalizationCandidate<Position>[];
  evidencePreview?: { storedCandidates: number; encoding: string; instructions: string };
  candidatesTotal: number;
  ruleVersion: string;
}
export interface AlertsData {
  alerts: Alert[];
  alertsTotal: number;
  ruleVersion: string;
}
export interface ContentCandidate {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
  observedPages: string[];
  contentPresence: string;
  reason: string;
}

export interface CandidatesData {
  candidates: ContentCandidate[];
  candidatesTotal: number;
}

// One counter for the entire tool, including nested queries, retries and
// failures. A caller-supplied budget stays shared across composed tools.
async function runWithBudget<T>(
  deps: ToolDeps,
  run: (context: ToolDeps & { budget: RequestBudget }) => Promise<ToolEnvelope<T>>
): Promise<ToolEnvelope<T>> {
  const budget = deps.budget ?? new RequestBudget();
  try {
    const response = await run({ ...deps, provider: deps.provider ?? getAuthProvider(), budget });
    response.meta.oauthAttempts = budget.oauthAttemptsUsed;
    return response;
  } catch (err) {
    return fail<T>(err, budget.attemptsUsed, budget.oauthAttemptsUsed);
  }
}

function source(deps: ToolDeps): { ds: FetchGscDataSource; budget: RequestBudget; allowlist: string[] | null } {
  const budget = deps.budget ?? new RequestBudget();
  const allowlist = deps.allowlist !== undefined ? deps.allowlist : getInstanceAllowlist();
  const ds = new FetchGscDataSource(deps.provider ?? getAuthProvider(), {
    budget,
    fetchImpl: deps.fetchImpl,
    allowlist,
  });
  return { ds, budget, allowlist };
}

export const SUPPORTED_DIMENSIONS = ["date", "page", "query", "country", "device", "hour", "searchAppearance", "brandedClassification"];
const WINDOW_SEARCH_TYPES = ["web", "image", "video", "news", "discover", "googleNews"];
export const SUPPORTED_SEARCH_TYPES = [...WINDOW_SEARCH_TYPES, "webMultimodal"];

export function gscCapabilities(deps: ToolDeps = {}): ToolEnvelope<Record<string, unknown>> {
  const allowlist = deps.allowlist !== undefined ? deps.allowlist : getInstanceAllowlist();
  const provider = deps.provider ?? getAuthProvider();
  const described = provider.describe();
  // Explicit allow-all stays exactly `["all"]` in the display: it covers
  // every current + future property and is distinct from an empty allowlist.
  const allowAll = isAllowAllAllowlist(allowlist);
  // The write trio is gated at execution by assertWriteEnabled (full scope
  // plus GSC_ENABLE_WRITE=1): probe that same gate here so capabilities
  // stops claiming them disabled on installs where they actually run.
  let writesDisabled = true;
  try {
    assertWriteEnabled("capabilities probe");
    writesDisabled = false;
  } catch {
    writesDisabled = true;
  }
  return ok(
    {
      version: CLI_VERSION,
      tools: CANONICAL_TOOLS,
      auth: described,
      activeProfileAlias: getInstanceAlias(),
      allowedSites: allowlist,
      limits: {
        resultLimitDefault: 50,
        resultLimitMax: 200,
        maxFetchRowsDefault: 5000,
        maxFetchRowsMax: 50000,
        inspectUrlsMax: 10,
        inspectConcurrency: 3,
        reportSitesMax: MAX_REPORT_SITES,
        imageDownloadsMax: MAX_IMAGE_DOWNLOADS,
        imageRowsPerPageMax: MAX_IMAGE_ROWS_PER_PAGE,
        dataAttemptsMax: 12,
        oauthRenewalsMax: MAX_OAUTH_RENEWALS,
        responseBytesTarget: 48 * 1024,
      },
      supportedDimensions: SUPPORTED_DIMENSIONS,
      supportedSearchTypes: SUPPORTED_SEARCH_TYPES,
      searchAnalyticsScopes: ANALYTICS_SCOPES,
      generativeAi: { searchTypes: AI_SEARCH_TYPES, availableFrom: AI_START_DATE, metrics: ["clicks", "impressions", "ctr"] },
      searchAnalyticsFilterListDimensions: FILTER_LIST_DIMENSIONS,
      dataStates: ["final", "all", "hourly_all"],
      historyEnabled: process.env.GSC_HISTORY === "1",
      auditLimits: { deadlineMs: 60000, idleTtlMs: 900000, sessionsMax: 100, memoryBytesMax: 67108864, inspectUrlsMax: 10, crawlPagesDefault: 100, crawlPagesMax: 500 },
      disabledCapabilities: [
        ...(writesDisabled ? ["gsc_submit_url", "gsc_submit_batch", "gsc_submit_sitemap"] : []),
      ],
    },
    { source: "local_status", fetchedAt: null },
    {
      warnings:
        allowlist !== null && !allowAll && allowlist.length === 0
          ? [{ code: "NO_ALLOWLIST", message: "instance allowlist is empty: property tools will refuse every call" }]
          : [],
    }
  );
}

// --- T02 gsc_list_sites ---

export async function gscListSites(deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    const { ds, budget, allowlist } = source(context);
    const all = await ds.listSites();
    // The model only ever sees this instance's authorized properties.
    // Explicit allow-all (`["all"]`) returns every visible property with
    // no allowlist truncation; future properties are included automatically.
    const allowAll = isAllowAllAllowlist(allowlist);
    const sites = allowlist === null || allowAll ? all : all.filter((s) => allowlist.includes(s.siteUrl));
    return ok({ sites }, { source: "google_search_console", fetchedAt }, {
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

export interface SearchAnalyticsInput {
  siteUrl: string;
  startDate?: string;
  endDate?: string;
  preset?: string;
  dimensions: string[];
  filters?: Array<{ dimension: string; operator: string; expression: string }>;
  filterLists?: AnalyticsFilterList[];
  scope?: AnalyticsScope;
  searchType?: string;
  dataState?: string;
  aggregationType?: string;
  sortBy?: string;
  sortDirection?: string;
  resultLimit?: number;
  maxFetchRows?: number;
}

export type SortField = "clicks" | "impressions" | "ctr" | "position";

function threshold(name: string, value?: number, max = Infinity): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > max)) {
    const range = Number.isFinite(max) ? `between 0 and ${max}` : "non-negative";
    throw new GscError("INVALID_ARGUMENT", `${name} must be a finite number ${range}.`);
  }
}

function resultLimit(value: number = 50): number {
  if (!Number.isInteger(value) || value < 1 || value > 200) {
    throw new GscError("INVALID_ARGUMENT", "resultLimit must be an integer between 1 and 200");
  }
  return value;
}

const FILTER_OPERATORS = new Set(["equals", "notEquals", "contains", "notContains", "includingRegex", "excludingRegex"]);

function validateFilters(filters: SearchCommon["filters"]) {
  if (filters !== undefined && !Array.isArray(filters)) {
    throw new GscError("INVALID_ARGUMENT", "filters must be an array.");
  }
  for (const f of filters ?? []) {
    if (!f || typeof f.dimension !== "string" || !f.dimension.trim() || !FILTER_OPERATORS.has(f.operator) ||
        typeof f.expression !== "string" || f.expression.length > 4096) {
      throw new GscError("INVALID_ARGUMENT", "Each filter needs a dimension, a supported operator and an expression of at most 4096 characters.");
    }
  }
}

function queryOptions(input: SearchCommon) {
  if ("scope" in input && input.scope !== undefined) {
    throw new GscError("INVALID_ARGUMENT", "Use gsc_search_analytics for scope-specific queries.");
  }
  const searchType = input.searchType ?? "web";
  const dataState = input.dataState ?? "final";
  const maxFetchRows = input.maxFetchRows ?? 5000;
  if (!WINDOW_SEARCH_TYPES.includes(searchType)) {
    throw new GscError("INVALID_ARGUMENT", `Unsupported searchType "${searchType}" for this analysis.`);
  }
  if (dataState !== "final" && dataState !== "all") {
    throw new GscError("INVALID_ARGUMENT", 'dataState must be "final" or "all"');
  }
  if (!Number.isInteger(maxFetchRows) || maxFetchRows < 1 || maxFetchRows > 50000) {
    throw new GscError("INVALID_ARGUMENT", "maxFetchRows must be an integer between 1 and 50000");
  }
  validateFilters(input.filters);
  return {
    searchType: searchType as AnalyticsQuery["searchType"],
    dataState: dataState as AnalyticsQuery["dataState"],
    maxFetchRows,
    filters: input.filters,
  };
}

interface InputStats {
  truncated: boolean;
  fetchedRows: number;
}

function queryStats(...results: ObservedResult[]): InputStats {
  return {
    truncated: results.some((r) => r.truncated),
    fetchedRows: results.reduce((n, r) => n + r.rows.length, 0),
  };
}

function analyticsCoverage(stats: InputStats, returnedRows: number, limited = false): Coverage {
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
async function parallelReads<T>(reads: Promise<T>[]): Promise<T[]> {
  const outcomes = await Promise.allSettled(reads);
  return outcomes.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

function validatedQuery(input: SearchAnalyticsInput): { query: AnalyticsQuery; sortBy: SortField; desc: boolean; limit: number } {
  if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
    throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
  }
  let startDate = input.startDate;
  let endDate = input.endDate;
  if ((startDate === undefined || endDate === undefined) && input.preset !== undefined) {
    const resolved = resolvePeriods({ preset: input.preset });
    startDate = resolved.current.startDate;
    endDate = resolved.current.endDate;
  }
  if (startDate === undefined || endDate === undefined || !validDate(startDate) || !validDate(endDate)) {
    throw new GscError("INVALID_ARGUMENT", "startDate/endDate must be real calendar dates in YYYY-MM-DD (or pass a valid preset)");
  }
  if (startDate > endDate) {
    throw new GscError("INVALID_ARGUMENT", "startDate must not be after endDate");
  }
  if (!Array.isArray(input.dimensions) || (input.dimensions.length === 0 && input.scope !== "generativeAi")) {
    throw new GscError("INVALID_ARGUMENT", "dimensions must be a non-empty list");
  }
  for (const d of input.dimensions) {
    if (!SUPPORTED_DIMENSIONS.includes(d)) {
      throw new GscError("INVALID_ARGUMENT", `dimension "${d}" is not supported (supported: ${SUPPORTED_DIMENSIONS.join(", ")})`);
    }
  }
  const searchType = input.searchType ?? "web";
  if (!SUPPORTED_SEARCH_TYPES.includes(searchType)) {
    throw new GscError("INVALID_ARGUMENT", `searchType "${searchType}" is not supported`);
  }
  const dataState = input.dataState ?? "final";
  if (!["final", "all", "hourly_all"].includes(dataState)) throw new GscError("INVALID_ARGUMENT", "invalid dataState");
  if (dataState === "hourly_all" && !input.dimensions.includes("hour")) throw new GscError("INVALID_ARGUMENT", "hourly_all requires the hour dimension");
  if (input.dimensions.includes("hour") && dataState !== "hourly_all") throw new GscError("INVALID_ARGUMENT", "hour requires hourly_all");
  if (new Set(input.dimensions).size !== input.dimensions.length) throw new GscError("INVALID_ARGUMENT", "duplicate dimensions");
  const sortBy = (input.sortBy ?? "clicks") as SortField;
  if (!["clicks", "impressions", "ctr", "position"].includes(sortBy)) {
    throw new GscError("INVALID_ARGUMENT", "sortBy must be clicks, impressions, ctr or position");
  }
  const desc = (input.sortDirection ?? "desc") !== "asc";
  if (input.sortDirection !== undefined && input.sortDirection !== "asc" && input.sortDirection !== "desc") {
    throw new GscError("INVALID_ARGUMENT", 'sortDirection must be "asc" or "desc"');
  }
  const limit = input.resultLimit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new GscError("INVALID_ARGUMENT", "resultLimit must be an integer between 1 and 200");
  }
  const maxFetchRows = input.maxFetchRows ?? 5000;
  if (!Number.isInteger(maxFetchRows) || maxFetchRows < 1 || maxFetchRows > 50000) {
    throw new GscError("INVALID_ARGUMENT", "maxFetchRows must be an integer between 1 and 50000");
  }
  validateFilters(input.filters);
  assertSearchAnalyticsRules(input);
  return {
    query: {
      startDate,
      endDate,
      dimensions: input.dimensions,
      filters: input.filters,
      filterLists: input.filterLists,
      scope: input.scope,
      searchType: searchType as AnalyticsQuery["searchType"],
      dataState: dataState as AnalyticsQuery["dataState"],
      aggregationType: input.aggregationType || undefined,
      maxFetchRows,
    },
    sortBy,
    desc,
    limit,
  };
}

function sortRows(rows: PerformanceRow[], sortBy: SortField, desc: boolean): PerformanceRow[] {
  const dir = desc ? -1 : 1;
  return [...rows].sort((a, b) => {
    // Unranked reports reject position sorting before transport.
    const diff = (a[sortBy]! - b[sortBy]!) * dir;
    if (diff !== 0) return diff;
    return a.keys.join("\u0000") < b.keys.join("\u0000") ? -1 : 1;
  });
}

function registerDataset(deps: ToolDeps, query: AnalyticsQuery, rows: PerformanceRow[]): { datasetId: string; datasetExpiresAt: string } {
  const alias = deps.profileAlias ?? getInstanceAlias() ?? "default(env)";
  const store = deps.store ?? datasets;
  const { dimensions } = query;
  const columns = [...dimensions, "clicks", "impressions", "ctr"];
  if (hasAveragePosition(query)) columns.push("position");
  const records = rows.map((r) => {
    const rec: Record<string, number | string | null> = {};
    dimensions.forEach((d, i) => {
      rec[d] = r.keys[i] ?? null;
    });
    rec.clicks = r.clicks;
    rec.impressions = r.impressions;
    rec.ctr = r.ctr;
    if (r.position !== undefined) rec.position = r.position;
    return rec;
  });
  const created = store.create(alias, columns, records);
  return { datasetId: created.id, datasetExpiresAt: created.expiresAt };
}
export async function gscSearchAnalytics(input: SearchAnalyticsInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  const budget = deps.budget ?? new RequestBudget();
  const context = { ...deps, budget };
  let ds: FetchGscDataSource | undefined;
  try {
    const { query, sortBy, desc, limit } = validatedQuery(input);
    ds = source(context).ds;
    const result = await ds.queryAnalytics(input.siteUrl, query);
    const sorted = sortRows(result.rows, sortBy, desc);
    const returned = sorted.slice(0, limit);
    const aggregate = query.dimensions.length === 0;
    const coverage: Coverage = {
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
    return ok(
      { rows: returned, responseAggregationType: "by_row", upstreamAggregationType: result.upstreamAggregationType, metadata: result.metadata, dimensions: query.dimensions },
      {
        source: "google_search_console",
        fetchedAt,
        siteUrl: input.siteUrl,
        period: { startDate: query.startDate, endDate: query.endDate },
        searchType: query.searchType,
        scope: query.scope ?? "overall",
        responseAggregationType: result.upstreamAggregationType,
        dataState: query.dataState,
      },
      {
        coverage,
        attempts: ds.dataAttemptsUsed,
        oauthAttempts: budget.oauthAttemptsUsed,
        ...registerDataset(context, query, sorted),
        warnings: [
          ...(aggregate ? [] : [sourceWarning]),
          ...(query.scope === "generativeAi" && query.startDate < AI_START_DATE
            ? [{ code: "AI_HISTORY_LIMIT", message: `Generative AI data is available only from ${AI_START_DATE}. Earlier dates have no coverage.` }] : []),
          ...(result.metadata ? [{ code: "PROVISIONAL_DATA", message: "Data at or after the incomplete date/hour may change; timestamps retain provider offsets.", details: result.metadata }] : []),
        ],
        shrink: (data) => {
          if (data.rows.length <= 1) return null;
          const smaller = data.rows.slice(0, Math.ceil(data.rows.length / 2));
          coverage.returnedRows = smaller.length;
          sourceDetails.returnedRows = smaller.length;
          coverage.truncatedByProduct = true;
          return { ...data, rows: smaller };
        },
      }
    );
  } catch (err) {
    return fail(err, ds?.dataAttemptsUsed ?? 0, budget.oauthAttemptsUsed);
  }
}

// --- T08 gsc_inspect_urls ---

export interface InspectInput {
  siteUrl: string;
  urls: string[];
  languageCode?: string;
}

export interface UrlResult {
  url: string;
  status: "ok" | "error";
  result?: unknown;
  error?: { code: string; message: string; retryable: boolean; suggestedAction?: string };
}

async function inspectOne(
  ds: FetchGscDataSource,
  siteUrl: string,
  url: string,
  languageCode: string | undefined
): Promise<UrlResult> {
  try {
    const result = await ds.inspectUrl(siteUrl, url, languageCode);
    return { url, status: "ok", result };
  } catch (err) {
    if (err instanceof GscError) {
      return { url, status: "error", error: {
        code: err.code, message: err.message, retryable: err.retryable, suggestedAction: err.suggestedAction,
      } };
    }
    return { url, status: "error", error: { code: "UPSTREAM_ERROR", message: "Inspection failed.", retryable: false } };
  }
}

export async function gscInspectUrls(input: InspectInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    if (!Array.isArray(input.urls) || input.urls.length < 1 || input.urls.length > 10) {
      throw new GscError("INVALID_ARGUMENT", "urls must hold between 1 and 10 URLs");
    }
    const { ds, budget } = source(context);
    const unique = [...new Set(input.urls)];
    const byUrl = new Map<string, UrlResult>();
    let next = 0;
    const workers = Array.from({ length: Math.min(3, unique.length) }, async () => {
      while (next < unique.length) {
        const url = unique[next++];
        byUrl.set(url, await inspectOne(ds, input.siteUrl, url, input.languageCode));
      }
    });
    await Promise.all(workers);
    const results = input.urls.map(url => byUrl.get(url)!);
    const failed = results.filter((r) => r.status === "error").length;
    const envelope = ok({ results }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: budget.attemptsUsed,
      coverage: {
        sourceGuarantee: "resource_response",
        apiPaginationComplete: true,
        fetchedRows: [...byUrl.values()].filter(r => r.status === "ok").length,
        returnedRows: results.length,
        truncatedByProduct: false,
        stoppedBecause: [],
      },
      warnings:
        failed > 0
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

export async function gscListSitemaps(siteUrl: string, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (typeof siteUrl !== "string" || siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const { ds, budget } = source(context);
    const sitemaps = await ds.listSitemaps(siteUrl);
    return ok({ sitemaps }, { source: "google_search_console", fetchedAt, siteUrl }, {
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

// --- T10 gsc_get_dataset ---

export interface GetDatasetInput {
  datasetId: string;
  cursor?: string;
  limit?: number;
  columns?: string[];
}

export async function gscGetDataset(input: GetDatasetInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  try {
    if (typeof input.datasetId !== "string" || input.datasetId.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "datasetId is required");
    }
    const alias = deps.profileAlias ?? getInstanceAlias() ?? "default(env)";
    const store = deps.store ?? datasets;
    const readPage = (limit?: number) => store.page(input.datasetId, alias, {
      cursor: input.cursor,
      limit,
      columns: input.columns,
    });
    const page = readPage(input.limit);
    const coverage: Coverage = {
      sourceGuarantee: "resource_response",
      apiPaginationComplete: null,
      fetchedRows: page.totalRows,
      returnedRows: page.rows.length,
      truncatedByProduct: false,
      stoppedBecause: [],
    };
    return ok(
      page,
      { source: "local_dataset", fetchedAt: null },
      {
        coverage,
        datasetId: page.datasetId,
        datasetExpiresAt: page.expiresAt,
        shrink: (data) => {
          if (data.rows.length <= 1) return null;
          // Regenerate the cursor at the actual end of the shorter page.
          const smaller = readPage(Math.ceil(data.rows.length / 2));
          coverage.returnedRows = smaller.rows.length;
          coverage.truncatedByProduct = true;
          coverage.stoppedBecause = ["responseBytes"];
          return smaller;
        },
      }
    );
  } catch (err) {
    return fail(err);
  }
}

// --- Shared period fetching ---

export interface PeriodInput {
  preset?: string;
  startDate?: string;
  endDate?: string;
  baseline?: string | { startDate: string; endDate: string };
}

function periodFor({ preset, startDate, endDate }: PeriodInput, baseline?: PeriodInput["baseline"]): PeriodInput {
  return { preset, startDate, endDate, baseline };
}

export interface SearchCommon {
  siteUrl: string;
  searchType?: string;
  dataState?: string;
  filters?: Array<{ dimension: string; operator: string; expression: string }>;
  maxFetchRows?: number;
  resultLimit?: number;
}

interface Windows extends InputStats {
  current: ObservedRow[];
  baseline: ObservedRow[] | null;
  periods: ResolvedPeriods;
  budget: RequestBudget;
  fetchedAt: string;
}

function periodWarnings(win: Windows, aggregate = false): Warning[] {
  const warnings: Warning[] = win.periods.warnings.map(message => ({ code: "PERIOD_NOTE", message }));
  if (!aggregate) return warnings;
  const missingPeriods = [];
  if (!win.current.length) missingPeriods.push("current");
  if (win.baseline?.length === 0) missingPeriods.push("baseline");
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
interface ReportPageReuse {
  periodSpecKey: string;
  periods?: ResolvedPeriods;
  requestKey?: string;
  windows?: Windows;
}

interface RecommendationQueryReuse {
  requestKey?: string;
  result?: ObservedResult;
}

function periodSpecKey(period: PeriodInput): string {
  return JSON.stringify([period.preset, period.startDate, period.endDate, period.baseline]);
}

// Keep the 1.3.1 raw analytics shape. Only the comparison layer needs
// a nullable rank to distinguish an absent observation from a zero.
async function observedAnalytics(ds: FetchGscDataSource, siteUrl: string, query: AnalyticsQuery): Promise<ObservedResult> {
  if (hasAveragePosition(query)) return ds.queryRankedAnalytics(siteUrl, query);
  const result = await ds.queryAnalytics(siteUrl, query);
  return { ...result, rows: result.rows.map(row => ({ ...row, position: row.position ?? null })) };
}

async function queryForRecommendations(ds: FetchGscDataSource, siteUrl: string, query: AnalyticsQuery, deps: ToolDeps): Promise<ObservedResult> {
  const reuse = (deps as ToolDeps & { [RECOMMENDATION_QUERY_REUSE]?: RecommendationQueryReuse })[RECOMMENDATION_QUERY_REUSE];
  if (!reuse || query.dimensions.length !== 1 || query.dimensions[0] !== "query") {
    return observedAnalytics(ds, siteUrl, query);
  }
  const key = JSON.stringify([
    siteUrl, query.startDate, query.endDate, query.dimensions, query.filters ?? [],
    query.searchType ?? "web", query.dataState ?? "final", query.maxFetchRows ?? 5000, query.rowLimit ?? 25000,
  ]);
  if (reuse.requestKey === key && reuse.result) return reuse.result;
  const result = await observedAnalytics(ds, siteUrl, query);
  reuse.requestKey = key;
  reuse.result = result;
  return result;
}

async function fetchWindows(
  siteUrl: string,
  dimensions: string[],
  period: PeriodInput,
  common: SearchCommon,
  deps: ToolDeps
): Promise<Windows> {
  const reuse = (deps as ToolDeps & { [REPORT_PAGE_REUSE]?: ReportPageReuse })[REPORT_PAGE_REUSE];
  const canReuse = dimensions.length === 1 && dimensions[0] === "page" && reuse?.periodSpecKey === periodSpecKey(period);
  const periods = canReuse && reuse ? (reuse.periods ??= resolvePeriods(period)) : resolvePeriods(period);
  const base = { dimensions, ...queryOptions(common) };
  const requestKey = canReuse ? JSON.stringify([
    siteUrl, dimensions, periods.current, periods.baseline, base.filters ?? [], base.searchType, base.dataState, base.maxFetchRows,
  ]) : null;
  if (requestKey !== null && reuse?.requestKey === requestKey && reuse.windows) return reuse.windows;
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
function aggregateChanges(current: Totals, baseline: Totals, changeObserved: boolean) {
  if (changeObserved) return { changeObserved, ...compareCounts(current, baseline) };
  return { changeObserved, deltaClicks: null, deltaClicksPct: null, deltaImpressions: null, deltaImpressionsPct: null };
}

// --- T04 gsc_performance_overview ---

export interface OverviewInput extends PeriodInput, SearchCommon {
  includeTimeline?: boolean;
  includeComparison?: boolean;
}

export interface OverviewData {
  totals: { clicks: number; impressions: number; ctr: number | null; position: number | null };
  timeline?: PerformanceRow[];
  comparison: unknown;
  period: DateRange;
  resolution: string;
}

export async function gscPerformanceOverview(input: OverviewInput, deps: ToolDeps = {}): Promise<ToolEnvelope<OverviewData>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<OverviewData>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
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
    let timeline: PerformanceRow[] | undefined;
    if (input.includeTimeline ?? true) {
      const timeWin = await fetchWindows(input.siteUrl, ["date"], periodFor(input), input, context);
      timeline = timeWin.current.map(({ position, ...row }) => position === null ? row : { ...row, position });
      stats.truncated ||= timeWin.truncated;
      stats.fetchedRows += timeWin.fetchedRows;
    }
    const sources = [
      { source: "google_search_console" as const, fetchedAt, siteUrl: input.siteUrl, period: totalsWin.periods.current, searchType: input.searchType ?? "web", dataState: input.dataState ?? "final" },
    ];
    const warnings = periodWarnings(totalsWin, true);
    let comparison: unknown = null;
    if (wantComparison && totalsWin.baseline !== null && totalsWin.periods.baseline !== null) {
      const changeObserved = totalsWin.current.length > 0 && totalsWin.baseline.length > 0;
      const baseRow = sumTotals(totalsWin.baseline);
      comparison = {
        ...aggregateChanges(totalsOut, baseRow, changeObserved),
        baselineTotals: baseRow,
        baselinePeriod: totalsWin.periods.baseline,
      };
      sources.push({ source: "google_search_console" as const, fetchedAt, siteUrl: input.siteUrl, period: totalsWin.periods.baseline, searchType: input.searchType ?? "web", dataState: input.dataState ?? "final" });
    }
    return ok({ totals: totalsOut, timeline, comparison, period: totalsWin.periods.current, resolution: totalsWin.periods.resolution }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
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

// --- T05 gsc_compare_periods ---
// Only a known ranked surface (or the default web search) guarantees a numeric rank.
type RankedWindow = { searchType?: Exclude<SearchType, "discover" | "googleNews" | "webMultimodal"> };

export interface CompareInput extends PeriodInput, SearchCommon {
  scope?: never;
  dimension: string;
  orderBy?: string;
  sortDirection?: string;
}

export function gscComparePeriods(input: CompareInput & RankedWindow, deps?: ToolDeps): Promise<ToolEnvelope<CompareTotalsData | CompareDimensionalData>>;
export function gscComparePeriods(input: CompareInput, deps?: ToolDeps): Promise<ToolEnvelope<CompareTotalsData | CompareDimensionalData<number | null>>>;
export async function gscComparePeriods(input: CompareInput, deps: ToolDeps = {}): Promise<ToolEnvelope<CompareTotalsData | CompareDimensionalData<number | null>>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<CompareTotalsData | CompareDimensionalData<number | null>>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    if (!["page", "query", "country", "device", "none"].includes(input.dimension)) {
      throw new GscError("INVALID_ARGUMENT", "dimension must be page, query, country, device or none");
    }
    const orderBy = input.orderBy ?? "deltaClicks";
    if (!["deltaClicks", "deltaImpressions", "deltaCtrPp", "positionImprovement"].includes(orderBy)) {
      throw new GscError("INVALID_ARGUMENT", "orderBy must be deltaClicks, deltaImpressions, deltaCtrPp or positionImprovement");
    }
    const direction = input.sortDirection ?? "asc";
    if (direction !== "asc" && direction !== "desc") {
      throw new GscError("INVALID_ARGUMENT", 'sortDirection must be "asc" or "desc"');
    }
    const limit = resultLimit(input.resultLimit);
    const baseline = input.baseline ?? "previous_period";
    const dims = input.dimension === "none" ? [] : [input.dimension];
    const win = await fetchWindows(input.siteUrl, dims, periodFor(input, baseline), input, context);
    if (win.baseline === null || win.periods.baseline === null) {
      throw new GscError("INSUFFICIENT_DATA", "comparison needs a baseline period");
    }
    const sources = [
      { source: "google_search_console" as const, fetchedAt, siteUrl: input.siteUrl, period: win.periods.current },
      { source: "google_search_console" as const, fetchedAt, siteUrl: input.siteUrl, period: win.periods.baseline },
    ];
    const warnings = periodWarnings(win, input.dimension === "none");
    if (input.dimension === "none") {
      const cur = sumTotals(win.current);
      const base = sumTotals(win.baseline);
      const changeObserved = win.current.length > 0 && win.baseline.length > 0;
      return ok({
        current: cur, baseline: base, ...aggregateChanges(cur, base, changeObserved),
      }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
        attempts: win.budget.attemptsUsed,
        coverage: analyticsCoverage(win, win.fetchedRows),
        sources,
        warnings,
      });
    }
    const cmp = comparePeriods(win.current, win.baseline, orderBy as CompareOrder, direction as "asc" | "desc");
    const data: CompareDimensionalData<number | null> = {
      compared: cmp.compared.slice(0, limit),
      comparedTotal: cmp.compared.length,
      notObservedInCurrent: cmp.notObservedInCurrent.slice(0, limit),
      notObservedInCurrentTotal: cmp.notObservedInCurrent.length,
      notObservedInBaseline: cmp.notObservedInBaseline.slice(0, limit),
      notObservedInBaselineTotal: cmp.notObservedInBaseline.length,
    };
    const alias = context.profileAlias ?? getInstanceAlias() ?? "default(env)";
    const store = context.store ?? datasets;
    const dsColumns = [input.dimension, "observation", "deltaClicks", "deltaClicksPct", "deltaCtrPp", "deltaPosition"];
    const additionalColumns = [
      "currentClicks", "currentImpressions", "currentCtr", "currentPosition",
      "baselineClicks", "baselineImpressions", "baselineCtr", "baselinePosition",
      "deltaImpressions", "deltaImpressionsPct", "positionImprovement", "deltaClicksPctReason", "deltaImpressionsPctReason",
    ];
    const stored = store.create(
      alias,
      dsColumns,
      cmp.compared.map((r) => ({
        [input.dimension]: r.key,
        observation: r.observation,
        deltaClicks: r.deltaClicks,
        deltaClicksPct: r.deltaClicksPct,
        deltaCtrPp: r.deltaCtrPp,
        deltaPosition: r.deltaPosition,
        currentClicks: r.current!.clicks, currentImpressions: r.current!.impressions,
        currentCtr: r.current!.ctr, currentPosition: r.current!.position,
        baselineClicks: r.baseline!.clicks, baselineImpressions: r.baseline!.impressions,
        baselineCtr: r.baseline!.ctr, baselinePosition: r.baseline!.position,
        deltaImpressions: r.deltaImpressions, deltaImpressionsPct: r.deltaImpressionsPct,
        positionImprovement: r.positionImprovement,
        deltaClicksPctReason: r.deltaClicksPctReason ?? null,
        deltaImpressionsPctReason: r.deltaImpressionsPctReason ?? null,
      })),
      Date.now(), { additionalColumns }
    );
    // Keep the existing matched-only dataset. Make truncated unmatched
    // blocks recoverable without evicting that dataset in the same call.
    const registerMissing = (page: typeof data) => {
      if (page.notObservedDatasetId || (cmp.notObservedInCurrent.length <= page.notObservedInCurrent.length &&
          cmp.notObservedInBaseline.length <= page.notObservedInBaseline.length)) return;
      const absent = [...cmp.notObservedInCurrent, ...cmp.notObservedInBaseline];
      const additional = store.create(
        alias, [input.dimension, "observation", "clicks", "impressions", "ctr", "position"],
        absent.map(row => ({
          [input.dimension]: row.key, observation: row.observation, ...(row.current ?? row.baseline),
        })), Date.now(), { reservedBytes: stored.byteSize }
      );
      page.notObservedDatasetId = additional.id;
      page.notObservedDatasetExpiresAt = additional.expiresAt;
    };
    registerMissing(data);
    const rowCount = (page: typeof data) => page.compared.length + page.notObservedInCurrent.length + page.notObservedInBaseline.length;
    const coverage = analyticsCoverage(win, rowCount(data),
      [cmp.compared, cmp.notObservedInCurrent, cmp.notObservedInBaseline].some(rows => rows.length > limit));
    coverage.sortAppliedTo = "retrieved_dataset";
    return ok(data, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: win.budget.attemptsUsed,
      sources,
      datasetId: stored.id,
      datasetExpiresAt: stored.expiresAt,
      coverage,
      shrink: page => {
        const halve = <T>(rows: T[]) => rows.slice(0, Math.ceil(rows.length / 2));
        const smaller = {
          ...page, compared: halve(page.compared), notObservedInCurrent: halve(page.notObservedInCurrent),
          notObservedInBaseline: halve(page.notObservedInBaseline),
        };
        if (rowCount(smaller) === rowCount(page)) return null;
        registerMissing(smaller);
        coverage.returnedRows = rowCount(smaller);
        coverage.truncatedByProduct = true;
        if (!coverage.stoppedBecause.includes("responseSize")) coverage.stoppedBecause.push("responseSize");
        return smaller;
      },
      warnings: [...warnings, { code: "SOURCE_NOT_EXHAUSTIVE", message: "Keys absent from a top-N slice are not observed, not zero." }],
    });
  });
}

// --- T06 gsc_page_queries / T07 gsc_query_pages ---

export interface PageQueriesInput extends PeriodInput, SearchCommon {
  pageUrl: string;
}

export interface QueryPagesInput extends PeriodInput, SearchCommon {
  query: string;
}

export async function gscPageQueries(input: PageQueriesInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  try {
    if (typeof input.pageUrl !== "string" || input.pageUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "pageUrl is required: the exact page URL");
    }
    const periods = resolvePeriods(input);
    return gscSearchAnalytics({
      siteUrl: input.siteUrl, searchType: input.searchType, dataState: input.dataState,
      resultLimit: input.resultLimit, maxFetchRows: input.maxFetchRows,
      startDate: periods.current.startDate,
      endDate: periods.current.endDate,
      dimensions: ["query"],
      filters: [...(input.filters ?? []), { dimension: "page", operator: "equals", expression: input.pageUrl }],
    }, deps);
  } catch (err) {
    return fail(err);
  }
}

export async function gscQueryPages(input: QueryPagesInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  try {
    if (input.searchType === "webMultimodal") {
      throw new GscError("INVALID_ARGUMENT", 'searchType "webMultimodal" is not supported by gsc_query_pages', {
        suggestedAction: 'Use gsc_search_analytics with searchType "webMultimodal" and a supported grouping.',
      });
    }
    if (typeof input.query !== "string" || input.query.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "query is required: the exact query string");
    }
    const periods = resolvePeriods(input);
    return gscSearchAnalytics({
      siteUrl: input.siteUrl, searchType: input.searchType, dataState: input.dataState,
      resultLimit: input.resultLimit, maxFetchRows: input.maxFetchRows,
      startDate: periods.current.startDate,
      endDate: periods.current.endDate,
      dimensions: ["page"],
      filters: [...(input.filters ?? []), { dimension: "query", operator: "equals", expression: input.query }],
    }, deps);
  } catch (err) {
    return fail(err);
  }
}

// --- T11 gsc_find_opportunities ---

async function readDeclineWindows(
  ds: FetchGscDataSource,
  siteUrl: string,
  period: PeriodInput,
  base: Pick<AnalyticsQuery, "dimensions"> & ReturnType<typeof queryOptions>,
  { windowDays = 28, minBaseClicks, minDeclinePct }: DecliningOpts
) {
  if (!Number.isInteger(windowDays) || windowDays < 7 || windowDays > 90) {
    throw new GscError("INVALID_ARGUMENT", "windowDays must be an integer between 7 and 90");
  }
  threshold("minBaseClicks", minBaseClicks);
  threshold("minDeclinePct", minDeclinePct, 100);
  const end = resolvePeriods(period).current.endDate;
  const recent = { startDate: shiftDays({ startDate: end, endDate: end }, 1 - windowDays).startDate, endDate: end };
  const middle = shiftDays(recent, -windowDays);
  const oldest = shiftDays(recent, -2 * windowDays);
  // The rule consumes newest first. The dated output is chronological.
  const results = await parallelReads([recent, middle, oldest].map(range => observedAnalytics(ds, siteUrl, { ...base, ...range })));
  const result = declining([results[0].rows, results[1].rows, results[2].rows], { windowDays, minBaseClicks, minDeclinePct });
  return { results, result, windows: [oldest, middle, recent] };
}

export interface OpportunitiesInput extends PeriodInput, SearchCommon, DecliningOpts {
  kind: string;
  dimension?: string;
  minImpressions?: number;
  minPosition?: number;
  maxPosition?: number;
  maxCtr?: number;
  targetCtr?: number;
  maxClicks?: number;
  benchmarkCurve?: Array<{ maxPosition: number; expectedCtr: number }>;
}

export async function gscFindOpportunities(input: OpportunitiesInput, deps: ToolDeps = {}): Promise<ToolEnvelope<OpportunityResult>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<OpportunityResult>(deps, async (context) => {
    const kinds = ["low_ctr", "striking_distance", "declining", "ctr_benchmark", "low_clicks"];
    if (!kinds.includes(input.kind)) {
      throw new GscError("INVALID_ARGUMENT", `kind must be ${kinds.join(", ")}`);
    }
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const dimension = input.dimension ?? "query";
    if (dimension !== "query" && dimension !== "page") {
      throw new GscError("INVALID_ARGUMENT", 'dimension must be "query" or "page"');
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
      throw new GscError("INVALID_ARGUMENT", "minPosition must not exceed maxPosition.");
    }
    for (const point of input.benchmarkCurve ?? []) {
      threshold("maxPosition", point.maxPosition);
      threshold("expectedCtr", point.expectedCtr, 1);
    }
    if (input.kind === "declining") {
      const { results, result } = await readDeclineWindows(ds, input.siteUrl, input, base, input);
      return ok({ ...result, candidates: result.candidates.slice(0, limit) }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
        attempts: budget.attemptsUsed,
        coverage: analyticsCoverage(queryStats(...results), Math.min(limit, result.candidates.length), result.candidates.length > limit),
        warnings: [{ code: "HEURISTIC", message: `rule ${result.ruleVersion}: ${result.limitation}` }],
      });
    }
    const periods = resolvePeriods(input);
    const queried = await queryForRecommendations(ds, input.siteUrl, { ...base, startDate: periods.current.startDate, endDate: periods.current.endDate }, context);
    const result = findOpportunities(input.kind, queried.rows, {
      minImpressions: input.minImpressions,
      minPosition: input.minPosition,
      maxPosition: input.maxPosition,
      maxCtr: input.maxCtr,
      targetCtr: input.targetCtr,
      maxClicks: input.maxClicks,
      curve: input.benchmarkCurve,
    });
    return ok({ ...result, candidates: result.candidates.slice(0, limit) }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: budget.attemptsUsed,
      coverage: {
        ...analyticsCoverage(queryStats(queried), Math.min(limit, result.candidates.length), result.candidates.length > limit),
        sortAppliedTo: "retrieved_dataset",
      },
      warnings: [{ code: "HEURISTIC", message: `rule ${result.ruleVersion}: ${result.limitation}` }],
    });
  });
}

// --- T12 gsc_detect_cannibalization ---

export interface CannibalizationInput extends PeriodInput, SearchCommon {
  scope?: never;
  includeTimeline?: boolean;
  timelineQueryLimit?: number;
  minDailyImpressions?: number;
  minPages?: number;
  minImpressionsPerPage?: number;
  minSharePct?: number;
}

export function gscDetectCannibalization(input: CannibalizationInput & RankedWindow, deps?: ToolDeps): Promise<ToolEnvelope<CannibalizationData>>;
export function gscDetectCannibalization(input: CannibalizationInput, deps?: ToolDeps): Promise<ToolEnvelope<CannibalizationData<number | null>>>;
export async function gscDetectCannibalization(input: CannibalizationInput, deps: ToolDeps = {}): Promise<ToolEnvelope<CannibalizationData<number | null>>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<CannibalizationData<number | null>>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const limit = resultLimit(input.resultLimit);
    if (input.minPages !== undefined && (!Number.isSafeInteger(input.minPages) || input.minPages < 2)) {
      throw new GscError("INVALID_ARGUMENT", "minPages must be an integer of at least 2.");
    }
    threshold("minSharePct", input.minSharePct, 100);
    threshold("minImpressionsPerPage", input.minImpressionsPerPage);
    const win = await fetchWindows(input.siteUrl, ["query", "page"], periodFor(input), input, context);
    const all = detectCannibalization(win.current, {
      minPages: input.minPages,
      minImpressionsPerPage: input.minImpressionsPerPage,
      minSharePct: input.minSharePct,
    });
    const temporalWarnings: Array<{ code: string; message: string }> = [];
    if (input.includeTimeline) {
      const cap = input.timelineQueryLimit ?? 5, minDaily = input.minDailyImpressions ?? 10;
      if (!Number.isInteger(cap) || cap < 1 || cap > 10 || !Number.isInteger(minDaily) || minDaily < 1) throw new GscError("INVALID_ARGUMENT", "timelineQueryLimit must be 1..10 and minDailyImpressions a positive integer");
      const { ds } = source(context);
      for (const candidate of all.slice(0, limit)) { candidate.temporalAnalysisStatus = "pending"; candidate.temporalPendingReason = "query_limit"; }
      for (const candidate of all.slice(0, Math.min(cap, limit))) {
        try {
          const result = await ds.queryRankedAnalytics(input.siteUrl, { ...win.periods.current, dimensions: ["date", "page"], filters: [...(input.filters ?? []), { dimension: "query", operator: "equals", expression: candidate.query }], searchType: (input.searchType ?? "web") as AnalyticsQuery["searchType"], dataState: (input.dataState ?? "final") as AnalyticsQuery["dataState"], maxFetchRows: input.maxFetchRows });
          candidate.temporalPendingReason = undefined;
          candidate.temporal = temporalEvidence(result.rows, minDaily);
          candidate.temporalAnalysisStatus = candidate.temporal.status;
          candidate.temporalCoverage = { fetchedRows: result.rows.length, truncated: result.truncated };
          if (result.truncated) temporalWarnings.push({ code: "PARTIAL", message: "Temporal rows truncated; evidence covers retrieved rows only" });
        } catch (err) {
          if (err instanceof GscError && err.code === "REQUEST_BUDGET_EXCEEDED") {
            for (const remaining of all.slice(0, Math.min(cap, limit))) if (remaining.temporalAnalysisStatus === "pending") remaining.temporalPendingReason = "request_budget";
            temporalWarnings.push({ code: "PARTIAL", message: "Temporal budget exhausted; remaining candidates pending" }); break; }
          candidate.temporalAnalysisStatus = "error"; candidate.temporalError = err instanceof GscError ? err.code : "UPSTREAM_ERROR";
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
      const stored = (context.store ?? datasets).create(context.profileAlias ?? getInstanceAlias() ?? "default(env)", ["index", "part", "parts", "evidenceBase64"], rows);
      const data: CannibalizationData<number | null> = { candidates: all.slice(0, limit), candidatesTotal: all.length, ruleVersion: CANNIBALIZATION_RULE_VERSION, evidencePreview: { storedCandidates: all.length, encoding: "base64 UTF-8 JSON", instructions: "Use gsc_get_dataset; group rows by index, concatenate evidenceBase64 by part, base64-decode and JSON.parse each candidate." } };
      // Source rows are query/page observations. Each subsequent timeline
      // has separate temporalCoverage on its candidate.
      const coverage = analyticsCoverage(win, data.candidates.length, all.length > limit);
      const { stoppedBecause } = coverage;
      if (all.some((candidate) => candidate.temporalPendingReason === "query_limit")) stoppedBecause.push("timeline_query_limit");
      if (all.some((candidate) => candidate.temporalPendingReason === "request_budget")) stoppedBecause.push("request_budget");
      coverage.truncatedByProduct ||= stoppedBecause.length > 0;
      const envelope = ok(data, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, { attempts: win.budget.attemptsUsed, warnings: [{ code: "HEURISTIC", message: "candidates for editorial review, never an order to consolidate; temporal overlap unknown without a timeline" }, ...temporalWarnings], datasetId: stored.id, datasetExpiresAt: stored.expiresAt, coverage });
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
        if (bytes() > 48 * 1024) throw new GscError("INVALID_ARGUMENT", "response metadata exceeds the size limit; narrow the request");
      }
      return envelope;
    }
    return ok({ candidates: all.slice(0, limit), candidatesTotal: all.length, ruleVersion: CANNIBALIZATION_RULE_VERSION }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: win.budget.attemptsUsed,
      coverage: analyticsCoverage(win, Math.min(all.length, limit), all.length > limit),
      warnings: [{ code: "HEURISTIC", message: "candidates for editorial review, never an order to consolidate; temporal overlap unknown without a timeline" }],
    });
  });
}

// --- T13 gsc_analyze_segments ---

export interface SegmentsInput extends PeriodInput, SearchCommon {
  segments: Array<{ id: string; label: string; brandTerms?: string[]; pathPrefix?: string; country?: string; device?: string }>;
}

export async function gscAnalyzeSegments(input: SegmentsInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    if (!Array.isArray(input.segments) || input.segments.length < 1 || input.segments.length > 10) {
      throw new GscError("INVALID_ARGUMENT", "segments must hold between 1 and 10 definitions");
    }
    for (const s of input.segments) {
      if (typeof s.id !== "string" || s.id === "" || typeof s.label !== "string" || s.label === "") {
        throw new GscError("INVALID_ARGUMENT", "every segment needs a non-empty id and label");
      }
    }
    const limit = resultLimit(input.resultLimit);
    const dimensions = ["query", "page"];
    if (input.segments.some((s) => s.country)) dimensions.push("country");
    if (input.segments.some((s) => s.device)) dimensions.push("device");
    const win = await fetchWindows(input.siteUrl, dimensions, periodFor(input), input, context);
    const analysis = analyzeSegments(win.current, dimensions, input.segments);
    const segments = analysis.segments.slice(0, limit);
    return ok({ ...analysis, segments, ruleVersion: SEGMENTS_RULE_VERSION }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: win.budget.attemptsUsed,
      coverage: analyticsCoverage(win, segments.length, analysis.segments.length > limit),
      warnings: analysis.warnings.map((message) => ({ code: "SEGMENT_NOTE", message })),
    });
  });
}

// --- T14 gsc_export_dataset ---

export interface ExportInput {
  datasetId: string;
  format: string;
  name?: string;
}

export async function gscExportDataset(input: ExportInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  try {
    assertExportsEnabled();
    if (typeof input.datasetId !== "string" || input.datasetId.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "datasetId is required");
    }
    const alias = deps.profileAlias ?? getInstanceAlias() ?? "default(env)";
    const store = deps.store ?? datasets;
    const full = store.page(input.datasetId, alias, { limit: 200 });
    const all = full.rows;
    let cursor = full.nextCursor;
    while (cursor !== null) {
      const p = store.page(input.datasetId, alias, { cursor, limit: 200 });
      all.push(...p.rows);
      cursor = p.nextCursor;
    }
    const result = exportDataset(dataDir(), input.name ?? "dataset", input.format as "json" | "csv" | "markdown", full.columns, all, {
      datasetId: input.datasetId,
      columns: full.columns,
      totalRows: full.totalRows,
      exportedAt: new Date().toISOString(),
    });
    return ok({ export: result }, { source: "local_dataset", fetchedAt: null }, {});
  } catch (err) {
    return fail(err);
  }
}


// --- T15 gsc_analyze_traffic_drop ---

export interface TrafficDropInput extends PeriodInput, SearchCommon {
  dimension?: string;
  minAbsLoss?: number;
}

export interface DropAnalysis {
  key: string;
  currentClicks: number;
  baselineClicks: number;
  deltaClicks: number;
  observedSignals: string[];
  hypotheses: string[];
  missingEvidence: string[];
}

const DROP_MISSING_EVIDENCE = [
  "indexation status of affected pages (gsc_inspect_urls with explicit URLs)",
  "SERP competitor or layout changes (no data source in this server)",
  "site changes and deploys in the window (outside GSC)",
];

function analyzeDrop(key: string, cur: number, base: number, row: ComparedRow<number | null>): DropAnalysis {
  const signals: string[] = [];
  const hypotheses: string[] = [];
  if (row.deltaPosition !== null && row.deltaPosition > 2) {
    signals.push(`average position worsened by ${row.deltaPosition.toFixed(1)} places`);
    hypotheses.push("Ranking loss could contribute to the click drop. The cause is unknown from GSC alone.");
  } else {
    const baseCtr = row.baseline?.ctr ?? 0;
    const relCtr = baseCtr > 0 && row.current ? (row.current.ctr - baseCtr) / baseCtr : 0;
    if (relCtr < -0.3 || (relCtr < 0 && (row.deltaImpressions ?? 0) >= 0)) {
      signals.push(`CTR fell by ${(-100 * relCtr).toFixed(1)}% relative to the baseline`);
      hypotheses.push("Changes in titles or search features could affect CTR. Verify them separately.");
    } else if (row.deltaImpressions !== null && row.deltaImpressions < 0) {
      signals.push(`impressions fell by ${-row.deltaImpressions}`);
      hypotheses.push("lower search demand is one hypothesis among others, not a finding");
    } else {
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

export async function gscAnalyzeTrafficDrop(input: TrafficDropInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const dimension = input.dimension ?? "page";
    if (dimension !== "page" && dimension !== "query") {
      throw new GscError("INVALID_ARGUMENT", 'dimension must be "page" or "query"');
    }
    const minAbsLoss = input.minAbsLoss ?? 10;
    if (!Number.isFinite(minAbsLoss) || minAbsLoss < 0) {
      throw new GscError("INVALID_ARGUMENT", "minAbsLoss must be a finite non-negative number.");
    }
    const limit = resultLimit(input.resultLimit);
    const baseline = input.baseline ?? "previous_period";
    const win = await fetchWindows(input.siteUrl, [dimension], periodFor(input, baseline), input, context);
    if (win.baseline === null || win.periods.baseline === null) {
      throw new GscError("INSUFFICIENT_DATA", "traffic-drop analysis needs a baseline period");
    }
    const cmp = comparePeriods(win.current, win.baseline, "deltaClicks", "asc");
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
    return ok({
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

// --- T16 gsc_content_decay ---

export interface DecayInput extends PeriodInput, SearchCommon, DecliningOpts {
  dimension?: string;
}

export async function gscContentDecay(input: DecayInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (input.searchType === "webMultimodal") {
      throw new GscError("INVALID_ARGUMENT", 'searchType "webMultimodal" is not supported by gsc_content_decay', {
        suggestedAction: 'Use gsc_search_analytics with searchType "webMultimodal" for each period.',
      });
    }
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const dimension = input.dimension ?? "page";
    if (dimension !== "page" && dimension !== "query") {
      throw new GscError("INVALID_ARGUMENT", 'dimension must be "page" or "query"');
    }
    const limit = resultLimit(input.resultLimit);
    const { ds, budget } = source(context);
    const base = { dimensions: [dimension], ...queryOptions(input) };
    const { results, result, windows } = await readDeclineWindows(ds, input.siteUrl, periodFor(input), base, {
      windowDays: input.windowDays,
      minBaseClicks: input.minBaseClicks ?? (base.searchType === "image" ? 5 : 50),
      minDeclinePct: input.minDeclinePct,
    });
    const alias = context.profileAlias ?? getInstanceAlias() ?? "default(env)";
    const store = context.store ?? datasets;
    const stored = store.create(alias, [dimension, "clicks", "trend"], result.candidates.map((c) => ({ [dimension]: c.key, clicks: c.clicks, trend: c.reason })));
    return ok({ candidates: result.candidates.slice(0, limit), candidatesTotal: result.candidates.length, windows, ruleVersion: result.ruleVersion }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: budget.attemptsUsed,
      datasetId: stored.id,
      datasetExpiresAt: stored.expiresAt,
      coverage: analyticsCoverage(queryStats(...results), Math.min(limit, result.candidates.length), result.candidates.length > limit),
      warnings: [{ code: "HEURISTIC", message: `rule ${result.ruleVersion}: ${result.limitation}` }],
    });
  });
}

// --- T17 gsc_check_alerts ---

export const ALERT_RULES_VERSION = "t17.1";

export interface AlertsInput extends PeriodInput, SearchCommon {
  dimension?: string;
  minClickLoss?: number;
  ctrDropPpMin?: number;
  positionWorseByMin?: number;
  disappearedMinClicks?: number;
}

export interface Alert {
  id: string;
  severity: "critical" | "warning" | "info";
  rule: "click_loss" | "ctr_drop" | "position_drop" | "not_observed";
  entity: string;
  evidence: Record<string, number | string | null>;
  suggestedCheck: string;
}

export async function gscCheckAlerts(input: AlertsInput, deps: ToolDeps = {}): Promise<ToolEnvelope<AlertsData>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<AlertsData>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const dimension = input.dimension ?? "page";
    if (dimension !== "page" && dimension !== "query") {
      throw new GscError("INVALID_ARGUMENT", 'dimension must be "page" or "query"');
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
      throw new GscError("INSUFFICIENT_DATA", "alerts need a baseline period");
    }
    const stamp = win.periods.current.startDate;
    const alerts: Alert[] = [];
    const cmp = comparePeriods(win.current, win.baseline, "deltaClicks", "asc");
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
    return ok({ alerts: shown, alertsTotal: alerts.length, ruleVersion: ALERT_RULES_VERSION }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: win.budget.attemptsUsed,
      coverage: analyticsCoverage(win, shown.length, alerts.length > limit),
      warnings: [
        { code: "ON_DEMAND", message: "Evaluation on demand with fixed rule versions, not continuous monitoring." },
        ...periodWarnings(win),
      ],
    });
  });
}

// --- T18 gsc_content_candidates ---

export interface ContentCandidatesInput extends PeriodInput, SearchCommon {
  minImpressions?: number;
  minPosition?: number;
  maxExpand?: number;
}

export async function gscContentCandidates(input: ContentCandidatesInput, deps: ToolDeps = {}): Promise<ToolEnvelope<CandidatesData>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<CandidatesData>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const minImpressions = input.minImpressions ?? 50;
    const minPosition = input.minPosition ?? 20;
    threshold("minImpressions", minImpressions);
    threshold("minPosition", minPosition);
    const limit = resultLimit(input.resultLimit);
    const maxExpand = input.maxExpand ?? 5;
    if (!Number.isInteger(maxExpand) || maxExpand < 1 || maxExpand > 20) {
      throw new GscError("INVALID_ARGUMENT", "maxExpand must be an integer between 1 and 20");
    }
    const win = await fetchWindows(input.siteUrl, ["query"], periodFor(input), input, context);
    const queries = win.current
      .filter((r): r is AnalyticsRow => r.position !== null && r.impressions >= minImpressions && r.position >= minPosition)
      .sort((a, b) => b.impressions - a.impressions);
    const { ds, budget } = source(context);
    const candidates: ContentCandidate[] = [];
    const stats = { truncated: win.truncated, fetchedRows: win.fetchedRows };
    const warnings: Warning[] = [{ code: "CANDIDATE", message: "A query at position 25 may already have content. Review it before creating a page." }];
    let stoppedBy: "requestBudget" | "expansionFailed" | undefined;
    const common = queryOptions(input);
    const selected = queries.slice(0, Math.min(limit, maxExpand));
    for (const q of selected) {
      let pages: ObservedResult;
      try {
        pages = await ds.queryRankedAnalytics(input.siteUrl, {
          ...common,
          ...win.periods.current,
          dimensions: ["page"],
          filters: [...(input.filters ?? []), { dimension: "query", operator: "equals", expression: q.keys[0] }],
          maxFetchRows: Math.min(common.maxFetchRows, 50),
        });
      } catch (err) {
        // Keep completed expansions, but never mask cancellation or an invalid session.
        if (!candidates.length || !(err instanceof GscError) || err.code === "CANCELLED" || err.code.startsWith("AUTH_")) throw err;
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
    if (maxExpand < queries.length && maxExpand < limit) coverage.stoppedBecause.push("maxExpand");
    if (stoppedBy) coverage.stoppedBecause.push(stoppedBy);
    coverage.truncatedByProduct ||= candidates.length < queries.length;
    return ok({ candidates, candidatesTotal: queries.length }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: budget.attemptsUsed, coverage, warnings,
    });
  });
}

// A failed source is different from a successful query with no rows.
// Keep the existing successful sections and note which source was missing.
function trackSources(kind: "CATEGORY" | "SECTION") {
  const warnings: Warning[] = [];
  let firstError: ToolEnvelope<unknown>["error"];
  let successes = 0;
  function record(name: string, env: ToolEnvelope<unknown>): void {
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
  function finish(): Warning[] {
    if (!successes && firstError) {
      throw new GscError(firstError.code as GscError["code"], firstError.message, {
        retryable: firstError.retryable, suggestedAction: firstError.suggestedAction,
      });
    }
    return warnings;
  }
  return { record, finish };
}

// --- T19 gsc_content_recommendations ---

export interface RecommendationsInput extends PeriodInput, SearchCommon {
  categories?: string[];
  maxRecommendations?: number;
}

interface Recommendation {
  actionCandidate: string;
  entity: string;
  reason: string;
  priority: number;
  evidence: string[];
  checksBeforeAction: string[];
}

export async function gscContentRecommendations(input: RecommendationsInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const categories = input.categories ?? ["update", "create", "consolidate"];
    for (const c of categories) {
      if (!["update", "create", "consolidate"].includes(c)) {
        throw new GscError("INVALID_ARGUMENT", "categories must subset update, create, consolidate");
      }
    }
    const maxRecommendations = resultLimit(input.maxRecommendations ?? input.resultLimit ?? 20);
    const sources = trackSources("CATEGORY");
    const { budget } = context;
    const shared: ToolDeps & { [RECOMMENDATION_QUERY_REUSE]?: RecommendationQueryReuse } = { ...context };
    if (categories.includes("update") && categories.includes("create")) shared[RECOMMENDATION_QUERY_REUSE] = {};
    const alias = context.profileAlias ?? getInstanceAlias() ?? "default(env)";
    const store = context.store ?? datasets;
    const recs: Recommendation[] = [];
    const register = (columns: string[], rows: Array<Record<string, number | string | null>>): string => store.create(alias, columns, rows).id;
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
    return ok({ recommendations: shown, recommendationsTotal: recs.length }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: budget.attemptsUsed,
      warnings: [{ code: "CANDIDATE", message: "Actions are candidates with recoverable evidence, never automatic edits." }, ...sources.finish()],
    });
  });
}

// --- T20 gsc_multi_site_overview ---
export interface MultiSiteInput extends PeriodInput, Omit<SearchCommon, "siteUrl"> {
  sites: string[];
  includeComparison?: boolean;
}

export async function gscMultiSiteOverview(input: MultiSiteInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (!Array.isArray(input.sites) || input.sites.length < 1 || input.sites.length > 5) {
      throw new GscError("INVALID_ARGUMENT", "sites must hold between 1 and 5 explicit properties");
    }
    const { budget } = context;
    const uniqueSites = [...new Set(input.sites)];
    const siteWarnings = new Map<string, Warning[]>();
    const bySite = new Map<string, { status: string; data: unknown; error: ToolEnvelope<unknown>["error"] | null }>();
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
        } catch (err) {
          bySite.set(siteUrl, { status: "error", data: null, error: fail(err).error });
        }
      }
    });
    await Promise.all(workers);
    const results = input.sites.map((siteUrl) => ({ siteUrl, ...bySite.get(siteUrl)! }));
    results.sort((a, b) => a.siteUrl === b.siteUrl ? 0 : a.siteUrl < b.siteUrl ? -1 : 1);
    const failed = results.filter((r) => r.status !== "ok").length;
    const warnings: Warning[] = uniqueSites.flatMap(siteUrl => (siteWarnings.get(siteUrl) ?? []).map(note => ({
      ...note, details: { ...note.details, siteUrl },
    })));
    if (failed) warnings.push({ code: "PARTIAL", message: `${failed} of ${results.length} properties failed; successes preserved` });
    const envelope = ok({ sites: results }, { source: "google_search_console", fetchedAt }, {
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

// --- T21 gsc_generate_report ---

export interface ReportInput extends PeriodInput, Omit<SearchCommon, "siteUrl"> {
  siteUrl?: string;
  sites?: string[];
  sections?: string[];
  save?: boolean;
  detail?: string;
}

const REPORT_SECTIONS = ["summary", "movers", "opportunities", "images", "alerts", "limitations"] as const;

async function reportForSite(
  siteUrl: string, input: ReportInput, sections: readonly string[], context: ToolDeps,
  record: (section: string, env: ToolEnvelope<unknown>) => void
): Promise<string> {
  const period = periodFor(input, input.baseline ?? "previous_period");
  const query = { siteUrl, ...period, ...queryOptions({ ...input, siteUrl }) };
  const shared: ToolDeps & { [REPORT_PAGE_REUSE]?: ReportPageReuse } = { ...context };
  if (sections.includes("movers") && sections.includes("alerts")) {
    shared[REPORT_PAGE_REUSE] = { periodSpecKey: periodSpecKey(period) };
  }
  const parts = [`# Performance report: ${markdownText(siteUrl)}`, ""];
  const notes = new Set<string>();
  function collect(section: string, env: ToolEnvelope<unknown>): void {
    record(section, env);
    for (const warning of env.meta.warnings) {
      if (warning.code === "PERIOD_NOTE" || warning.code === "SOURCE_LIMIT") notes.add(warning.message);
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
    parts.push("## Movers", ...(d ? d.compared.map((r) => `- ${markdownText(r.key)}: ${r.deltaClicks ?? "?"} clicks`) : ["Movers unavailable."]), "");
  }
  if (sections.includes("opportunities")) {
    const opp = await gscFindOpportunities({ ...query, kind: "striking_distance", resultLimit: 5 }, shared);
    collect("Opportunities", opp);
    parts.push("## Opportunities", ...(opp.data?.candidates.map((c) => `- ${markdownText(c.key)}`) ?? ["Opportunities unavailable."]), "");
  }
  if (sections.includes("images")) {
    const img = await gscFindOpportunities({ ...query, kind: "low_clicks", searchType: "image", resultLimit: 5 }, shared);
    collect("Images", img);
    parts.push("## Images", ...(img.data?.candidates.map((c) => `- ${markdownText(c.key)}`) ?? ["Images unavailable."]), "");
  }
  if (sections.includes("alerts")) {
    const al = await gscCheckAlerts({ ...query, dimension: "page", resultLimit: 5 }, shared);
    collect("Alerts", al);
    parts.push("## Alerts", ...(al.data?.alerts.map((a) => `- [${a.severity}] ${markdownText(a.entity)}`) ?? ["Alerts unavailable."]), "");
  }
  if (sections.includes("limitations")) {
    parts.push("## Limitations", "Rows describe retrieved GSC data, not all searches. Positions are impression-weighted averages.", "");
  }
  for (const note of notes) parts.push(markdownText(note), "");
  return parts.join("\n");
}

export async function gscGenerateReport(input: ReportInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  return runWithBudget<unknown>(deps, async (context) => {
    if (input.save === true) assertExportsEnabled();
    const sites = [...new Set(input.sites?.length ? input.sites : [input.siteUrl ?? ""])];
    const sections = input.sections ?? [...REPORT_SECTIONS];
    for (const s of sections) {
      if (!(REPORT_SECTIONS as readonly string[]).includes(s)) {
        throw new GscError("INVALID_ARGUMENT", `sections must subset ${REPORT_SECTIONS.join(", ")}`);
      }
    }
    const allowed = context.allowlist !== undefined ? context.allowlist : getInstanceAllowlist();
    for (const site of sites) {
      if (typeof site !== "string" || !site.trim()) throw new GscError("INVALID_ARGUMENT", "An explicit property is required.");
      if (allowed !== null && !isAllowAllAllowlist(allowed) && !allowed.includes(site)) {
        throw propertyNotAllowed(site, allowed.length);
      }
    }
    const sources: Array<Omit<Provenance, "servedAt">> = [];
    const status = trackSources("SECTION");
    const reports: string[] = [];
    for (const site of sites.slice(0, MAX_REPORT_SITES)) {
      const report = await reportForSite(site, input, sections, context, (section, env) => {
        status.record(sites.length > 1 ? site + " " + section : section, env);
        if (env.status === "error") return;
        const { servedAt: _servedAt, ...provenance } = env.meta.provenance;
        sources.push(...(env.meta.sources ?? [provenance]));
      });
      reports.push(report);
    }
    const warnings = status.finish();
    const omittedSites = sites.length - reports.length;
    if (omittedSites > 0) {
      const message = `Report limited to ${MAX_REPORT_SITES} properties. Request the ${omittedSites} additional ${omittedSites === 1 ? "property" : "properties"} in a separate call.`;
      warnings.push({ code: "PARTIAL", message, details: { omittedSites } });
      reports.push(`> ${message}\n`);
    }
    const content = reports.join("\n");
    const provenance = { source: "local_dataset", fetchedAt: null } as const;
    const options = { attempts: context.budget.attemptsUsed, sources, warnings };
    const report = input.save === true ? { content, savedTo: exportReport(dataDir(), content).path } : { content };
    const response = ok(report, provenance, options);
    if (!response.meta.warnings.some(warning => warning.code === "SIZE_TRIMMED")) return response;

    // Each chunk fits in a single dataset row even after JSON escaping.
    // Use Unicode code points so pagination cannot separate a surrogate pair.
    const rows = Array.from(content.matchAll(/.{1,4096}/gsu), ([markdown], index) => ({ part: index + 1, markdown }));
    const alias = context.profileAlias ?? getInstanceAlias() ?? "default(env)";
    const stored = (context.store ?? datasets).create(alias, ["part", "markdown"], rows);
    const instructions = "Read the complete report with gsc_get_dataset using meta.datasetId. Concatenate the markdown fields in part order.";
    const preview = content.slice(0, Math.max(0, content.lastIndexOf("\n", 4096)));
    return ok({
      ...report, content: preview + "\n\n> " + instructions, contentTruncated: true,
    }, provenance, {
      ...options, datasetId: stored.id, datasetExpiresAt: stored.expiresAt,
      warnings: [...warnings, { code: "SIZE_TRIMMED", message: instructions }],
    });
  });
}

// --- T22 gsc_verify_claim ---

export interface ClaimInput {
  metric: string;
  value: number;
  siteUrl: string;
  preset?: string;
  startDate?: string;
  endDate?: string;
  searchType?: string;
  dataState?: string;
  filters?: Array<{ dimension: string; operator: string; expression: string }>;
  compareWithBaseline?: boolean;
  toleranceAbs?: number;
  toleranceRel?: number;
}

const CLAIM_METRICS = ["clicks", "impressions", "ctr", "position", "deltaClicks"] as const;

export async function gscVerifyClaim(input: ClaimInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (!CLAIM_METRICS.includes(input.metric as (typeof CLAIM_METRICS)[number])) {
      throw new GscError("INVALID_ARGUMENT", `metric must be ${CLAIM_METRICS.join(", ")}`);
    }
    if (typeof input.value !== "number" || !Number.isFinite(input.value)) {
      throw new GscError("INVALID_ARGUMENT", "value must be a finite number");
    }
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required");
    }
    const tolAbs = input.toleranceAbs ?? 0;
    const tolRel = input.toleranceRel ?? 0;
    if (![tolAbs, tolRel].every((value) => Number.isFinite(value) && value >= 0)) {
      throw new GscError("INVALID_ARGUMENT", "Tolerances must be finite non-negative numbers.");
    }
    const win = await fetchWindows(input.siteUrl, [], periodFor(input, input.compareWithBaseline ? "previous_period" : undefined), { siteUrl: input.siteUrl, searchType: input.searchType, dataState: input.dataState, filters: input.filters }, context);
    const unverifiable = (reason: string) => ok(
      { verification: { verdict: "unverifiable", reason } },
      { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl },
      { attempts: win.budget.attemptsUsed }
    );
    if (!win.current.length) return unverifiable("no comparable observations in scope");
    const current = sumTotals(win.current);
    let observed: number | null;
    if (input.metric === "deltaClicks") {
      if (!win.baseline?.length) return unverifiable("delta needs observations in a baseline period");
      observed = current.clicks - sumTotals(win.baseline).clicks;
    } else {
      observed = current[input.metric as keyof Totals];
    }
    if (observed === null) return unverifiable("no comparable observations in scope");
    const diff = Math.abs(observed - input.value);
    const rel = input.value !== 0 ? diff / Math.abs(input.value) : (diff === 0 ? 0 : Infinity);
    const verified = diff <= tolAbs || rel <= tolRel;
    return ok({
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

// --- T23 gsc_compare_web_image ---

export interface WebImageInput extends PeriodInput, SearchCommon {
  dimension?: string;
  resultLimit?: number;
}

export async function gscCompareWebImage(input: WebImageInput, deps: ToolDeps = {}): Promise<ToolEnvelope<unknown>> {
  const fetchedAt = new Date().toISOString();
  return runWithBudget<unknown>(deps, async (context) => {
    if (typeof input.siteUrl !== "string" || input.siteUrl.trim() === "") {
      throw new GscError("INVALID_ARGUMENT", "siteUrl is required: the exact GSC property identifier");
    }
    const dimension = input.dimension ?? "query";
    if (dimension !== "query" && dimension !== "page") {
      throw new GscError("INVALID_ARGUMENT", 'dimension must be "query" or "page"');
    }
    const limit = resultLimit(input.resultLimit);
    const { budget } = context;
    const period = periodFor(input);
    const [web, image] = await parallelReads([
      fetchWindows(input.siteUrl, [dimension], period, { ...input, searchType: "web" }, context),
      fetchWindows(input.siteUrl, [dimension], period, { ...input, searchType: "image" }, context),
    ]);
    const keyOf = (keys: string[]): string => keys.join(" ");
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
    return ok({ rows: rows.slice(0, limit), rowsTotal: rows.length }, { source: "google_search_console", fetchedAt, siteUrl: input.siteUrl }, {
      attempts: budget.attemptsUsed,
      coverage: {
        ...analyticsCoverage({ truncated: web.truncated || image.truncated, fetchedRows: web.fetchedRows + image.fetchedRows },
          Math.min(limit, rows.length), rows.length > limit),
        sortAppliedTo: "retrieved_dataset",
      },
      warnings: [{ code: "SURFACES", message: "Web and image are separate universes: no unique-audience sums, no cross-surface CTR transfer." }],
    });
  });
}

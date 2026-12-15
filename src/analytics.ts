import type { searchconsole_v1 } from "googleapis";
import { getSearchConsoleClient, resolveSiteUrl, type SearchConsoleClient } from "./auth.js";
import { assertSiteAllowed } from "./profiles.js";
import { parseLegacyAnalytics } from "./gsc/client.js";
import { pacificDay, shiftDays } from "./gsc/periods.js";
import { GscError, throwForResponse } from "./gsc/errors.js";
import { assertSearchAnalyticsRules, hasAveragePosition, type AnalyticsFilterList, type AnalyticsScope } from "./gsc/analytics-rules.js";
import type { AnalyticsFilter, SearchType, PerformanceRow } from "./gsc/client.js";

export interface SearchAnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface QueryParams {
  startDate: string;
  endDate: string;
  dimensions: string[];
  dimensionFilterGroups?: Array<{
    groupType?: string;
    filters?: AnalyticsFilter[];
    filterLists?: AnalyticsFilterList[];
  }>;
  rowLimit?: number;
  maxTotalRows?: number;
  type?: SearchType;
  scope?: AnalyticsScope;
  aggregationType?: string;
}

function phrase(parts: readonly string[]): string {
  return parts.join("");
}

// The legacy tool ends yesterday in Search Console's time zone.
// Shift calendar days in UTC so daylight-saving changes cannot skew a window.
export function getDateRange(days: number, now = new Date()): { startDate: string; endDate: string } {
  if (!Number.isSafeInteger(days) || days < 1) {
    throw new GscError("INVALID_ARGUMENT", "days must be a positive integer.");
  }
  const today = pacificDay(now);
  const day = { startDate: today, endDate: today };
  return { startDate: shiftDays(day, -days).startDate, endDate: shiftDays(day, -1).endDate };
}

export function getPriorDateRange(days: number, now = new Date()): { startDate: string; endDate: string } {
  return shiftDays(getDateRange(days, now), -days);
}

function budgetExceeded(limit: number): GscError {
  return new GscError(
    "REQUEST_BUDGET_EXCEEDED",
    phrase([
      "GenAI pull exceeded ",
      String(limit),
      " rows; narrow `days` and retry ",
      "(no partial data returned)",
    ]),
    { suggestedAction: phrase(["narrow `days` to a smaller window ", "and retry"]) },
  );
}

export type RankedQueryParams = QueryParams & {
  scope?: "overall";
  type?: Exclude<SearchType, "discover" | "googleNews">;
};

// The installed SDK forwards the JSON body and its generated group type predates filterLists.
type AnalyticsRequestBody = searchconsole_v1.Schema$SearchAnalyticsQueryRequest & Pick<QueryParams, "dimensionFilterGroups" | "scope">;

function requestBody(params: QueryParams, startRow: number, pageSize: number): AnalyticsRequestBody {
  const body: AnalyticsRequestBody = {
    startDate: params.startDate,
    endDate: params.endDate,
    dimensions: params.dimensions,
    dimensionFilterGroups: params.dimensionFilterGroups,
    rowLimit: pageSize,
    startRow,
    dataState: "all",
  };
  if (params.type) body.type = params.type;
  if (params.scope) body.scope = params.scope;
  if (params.aggregationType) body.aggregationType = params.aggregationType;
  return body;
}

export function fetchAllRows(params: RankedQueryParams, siteUrlOverride?: string, clientOverride?: SearchConsoleClient): Promise<SearchAnalyticsRow[]>;
export function fetchAllRows(params: QueryParams, siteUrlOverride?: string, clientOverride?: SearchConsoleClient): Promise<PerformanceRow[]>;
export async function fetchAllRows(
  params: QueryParams,
  siteUrlOverride?: string,
  clientOverride?: SearchConsoleClient,
): Promise<PerformanceRow[]> {
  assertSearchAnalyticsRules(params);
  const siteUrl = resolveSiteUrl(siteUrlOverride);
  assertSiteAllowed(siteUrl);
  const pageSize = params.rowLimit ?? 25000;
  const cap = params.maxTotalRows;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 25000 ||
      (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1))) {
    throw new GscError("INVALID_ARGUMENT", "rowLimit must be 1–25000 and maxTotalRows must be a positive integer.");
  }
  const client = clientOverride ?? (await getSearchConsoleClient());
  const ranked = hasAveragePosition(params);
  const collected: PerformanceRow[] = [];

  for (;;) {
    const startRow = collected.length;
    const requested = cap === undefined ? pageSize : Math.min(pageSize, cap - startRow + 1);
    const response = await client.searchanalytics.query({
      siteUrl, requestBody: requestBody(params, startRow, requested),
    }).catch((error: unknown) => {
      const failure = (error as { response?: { status?: number; data?: unknown } } | null)?.response;
      if (typeof failure?.status === "number") {
        throwForResponse(failure.status, "", failure.data, new Headers());
      }
      throw new GscError("UPSTREAM_ERROR", "Google did not return Search Analytics data.");
    });
    const page = parseLegacyAnalytics(response.data, ranked);
    if (cap !== undefined && (startRow + page.length > cap ||
        (startRow + page.length === cap && page.length >= requested))) {
      throw budgetExceeded(cap);
    }
    collected.push(...page);
    if (page.length < requested) return collected;
  }
}

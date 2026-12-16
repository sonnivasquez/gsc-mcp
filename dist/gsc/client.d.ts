import type { AuthProvider, SitesListEntry } from "../auth-provider.js";
import { RequestBudget } from "./budget.js";
import { type AnalyticsFilterList, type AnalyticsScope } from "./analytics-rules.js";
export type SearchType = "web" | "image" | "video" | "news" | "discover" | "googleNews" | "webMultimodal";
export type DataState = "final" | "all" | "hourly_all";
export interface AnalyticsFilter {
    dimension: string;
    operator: string;
    expression: string;
}
export interface AnalyticsQuery {
    startDate: string;
    endDate: string;
    dimensions: string[];
    filters?: AnalyticsFilter[];
    filterLists?: AnalyticsFilterList[];
    searchType?: SearchType;
    scope?: AnalyticsScope;
    dataState?: DataState;
    rowLimit?: number;
    maxFetchRows?: number;
    aggregationType?: string;
}
export interface AnalyticsRow<Position extends number | null = number> {
    keys: string[];
    clicks: number;
    impressions: number;
    ctr: number;
    position: Position;
}
export type PerformanceRow = Omit<AnalyticsRow, "position"> & {
    position?: number;
};
export interface QueryResult<Row extends PerformanceRow = AnalyticsRow> {
    rows: Row[];
    pagesFetched: number;
    truncated: boolean;
    upstreamAggregationType?: string;
    metadata?: {
        first_incomplete_date?: string;
        first_incomplete_hour?: string;
    };
}
export type ObservedRow = AnalyticsRow<number | null>;
export type ObservedResult = Omit<QueryResult, "rows"> & {
    rows: ObservedRow[];
};
export type PositionlessSearch = {
    searchType: "discover" | "googleNews";
} | {
    scope: "generativeAi";
};
export type SiteEntry = SitesListEntry;
export interface SitemapEntry {
    path: string;
    lastSubmitted: string | null;
    warnings: number;
    errors: number;
}
export declare function parseLegacyAnalytics(body: unknown, ranked: boolean): PerformanceRow[];
export interface DataSourceOpts {
    budget?: RequestBudget;
    fetchImpl?: typeof fetch;
    allowlist?: string[] | null;
    timeoutMs?: number;
    deadline?: number;
    signal?: AbortSignal;
}
export declare class FetchGscDataSource {
    private readonly provider;
    private readonly budget;
    private readonly fetchImpl;
    private readonly allowlist;
    private readonly timeoutMs;
    private readonly deadline?;
    private readonly signal?;
    private dataAttempts;
    constructor(provider: AuthProvider, opts?: DataSourceOpts);
    get dataAttemptsUsed(): number;
    private checkSite;
    private checkWebsite;
    private fetchOnce;
    private call;
    listSites(): Promise<SiteEntry[]>;
    queryRankedAnalytics(siteUrl: string, q: AnalyticsQuery): Promise<QueryResult>;
    queryAnalytics(siteUrl: string, q: AnalyticsQuery): Promise<QueryResult<PerformanceRow>>;
    private fetchAnalytics;
    inspectUrl(siteUrl: string, inspectionUrl: string, languageCode?: string): Promise<unknown>;
    listSitemaps(siteUrl: string): Promise<SitemapEntry[]>;
}

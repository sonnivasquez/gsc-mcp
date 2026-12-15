import { type SearchConsoleClient } from "./auth.js";
import { type AnalyticsFilterList, type AnalyticsScope } from "./gsc/analytics-rules.js";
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
export declare function getDateRange(days: number, now?: Date): {
    startDate: string;
    endDate: string;
};
export declare function getPriorDateRange(days: number, now?: Date): {
    startDate: string;
    endDate: string;
};
export type RankedQueryParams = QueryParams & {
    scope?: "overall";
    type?: Exclude<SearchType, "discover" | "googleNews">;
};
export declare function fetchAllRows(params: RankedQueryParams, siteUrlOverride?: string, clientOverride?: SearchConsoleClient): Promise<SearchAnalyticsRow[]>;
export declare function fetchAllRows(params: QueryParams, siteUrlOverride?: string, clientOverride?: SearchConsoleClient): Promise<PerformanceRow[]>;

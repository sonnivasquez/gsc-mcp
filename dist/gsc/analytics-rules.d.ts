import { z } from "zod";
export declare const ANALYTICS_SCOPES: readonly ["overall", "generativeAi"];
export type AnalyticsScope = typeof ANALYTICS_SCOPES[number];
export declare const AI_SEARCH_TYPES: string[];
export declare const AI_START_DATE = "2026-05-18";
export declare const FILTER_LIST_DIMENSIONS: readonly ["country", "device"];
export declare const analyticsFilterListsSchema: z.ZodArray<z.ZodObject<{
    dimension: z.ZodEnum<["country", "device"]>;
    expressions: z.ZodArray<z.ZodString, "many">;
}, "strict", z.ZodTypeAny, {
    dimension: "country" | "device";
    expressions: string[];
}, {
    dimension: "country" | "device";
    expressions: string[];
}>, "many">;
export type AnalyticsFilterList = z.infer<typeof analyticsFilterListsSchema>[number];
export interface AnalyticsRuleFilter {
    dimension: string;
    operator?: string;
    expression?: string;
}
interface AnalyticsRuleConditions {
    filters?: readonly AnalyticsRuleFilter[];
    filterLists?: readonly AnalyticsFilterList[];
}
export interface AnalyticsRuleInput extends AnalyticsRuleConditions {
    dimensions?: readonly string[];
    dimensionFilterGroups?: readonly AnalyticsRuleConditions[];
    searchType?: string;
    scope?: AnalyticsScope;
    sortBy?: string;
    type?: string;
    aggregationType?: string;
}
export declare function resolveReportType(input: AnalyticsRuleInput): string;
export declare function hasAveragePosition(input: AnalyticsRuleInput): boolean;
export declare function assertSearchAnalyticsRules(input: AnalyticsRuleInput): void;
export {};

import type { PerformanceRow, AnalyticsRow, ObservedRow } from "./client.js";
export type Observation = "observed_in_both" | "not_observed_in_current" | "not_observed_in_baseline";
export interface Metrics<Position extends number | null = number> {
    clicks: number;
    impressions: number;
    ctr: number;
    position: Position;
}
export interface ComparedRow<Position extends number | null = number> {
    key: string;
    observation: Observation;
    current: Metrics<Position> | null;
    baseline: Metrics<Position> | null;
    deltaClicks: number | null;
    deltaClicksPct: number | null;
    deltaClicksPctReason?: "ZERO_BASELINE";
    deltaImpressions: number | null;
    deltaImpressionsPct: number | null;
    deltaImpressionsPctReason?: "ZERO_BASELINE";
    deltaCtrPp: number | null;
    deltaPosition: number | null;
    positionImprovement: number | null;
}
export interface Comparison<Position extends number | null = number> {
    compared: ComparedRow<Position>[];
    notObservedInCurrent: ComparedRow<Position>[];
    notObservedInBaseline: ComparedRow<Position>[];
}
export type CompareOrder = "deltaClicks" | "deltaImpressions" | "deltaCtrPp" | "positionImprovement";
export declare function compareCounts(current: Totals, baseline: Totals): {
    deltaImpressionsPctReason?: "ZERO_BASELINE" | undefined;
    deltaImpressions: number;
    deltaImpressionsPct: number | null;
    deltaClicksPctReason?: "ZERO_BASELINE" | undefined;
    deltaClicks: number;
    deltaClicksPct: number | null;
};
export declare function comparePeriods<P extends number | null = number>(currentRows: AnalyticsRow<P>[], baselineRows: AnalyticsRow<P>[], orderBy?: CompareOrder, direction?: "asc" | "desc"): Comparison<P>;
export interface Totals {
    clicks: number;
    impressions: number;
    ctr: number | null;
    position: number | null;
}
export declare function addPositionWeight(weight: number | null, row: ObservedRow | PerformanceRow): number | null;
export declare function sumTotals(rows: (PerformanceRow | ObservedRow)[]): Totals;

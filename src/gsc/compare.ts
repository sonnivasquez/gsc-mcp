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

function pct(current: number, baseline: number): { value: number | null; zeroBaseline: boolean } {
  if (baseline <= 0) return { value: null, zeroBaseline: true };
  return { value: (100 * (current - baseline)) / baseline, zeroBaseline: false };
}

// Both inputs must be observed. A missing period cannot establish a zero baseline.
export function compareCounts(current: Totals, baseline: Totals) {
  const clicks = pct(current.clicks, baseline.clicks);
  const impressions = pct(current.impressions, baseline.impressions);
  return {
    deltaClicks: current.clicks - baseline.clicks,
    deltaClicksPct: clicks.value,
    ...(clicks.zeroBaseline ? { deltaClicksPctReason: "ZERO_BASELINE" as const } : {}),
    deltaImpressions: current.impressions - baseline.impressions,
    deltaImpressionsPct: impressions.value,
    ...(impressions.zeroBaseline ? { deltaImpressionsPctReason: "ZERO_BASELINE" as const } : {}),
  };
}

function comparePair<P extends number | null>(key: string, current: Metrics<P> | null, baseline: Metrics<P> | null): ComparedRow<P> {
  if (current !== null && baseline !== null) {
    return {
      key,
      observation: "observed_in_both",
      current,
      baseline,
      ...compareCounts(current, baseline),
      deltaCtrPp: 100 * (current.ctr - baseline.ctr),
      deltaPosition: current.position === null || baseline.position === null ? null : current.position - baseline.position,
      positionImprovement: current.position === null || baseline.position === null ? null : baseline.position - current.position,
    };
  }
  const empty: Pick<ComparedRow, "deltaClicks" | "deltaClicksPct" | "deltaImpressions" | "deltaImpressionsPct" | "deltaCtrPp" | "deltaPosition" | "positionImprovement"> = {
    deltaClicks: null,
    deltaClicksPct: null,
    deltaImpressions: null,
    deltaImpressionsPct: null,
    deltaCtrPp: null,
    deltaPosition: null,
    positionImprovement: null,
  };
  return {
    key,
    observation: current === null ? "not_observed_in_current" : "not_observed_in_baseline",
    current,
    baseline,
    ...empty,
  };
}

// Full outer join on the complete dimension key. Absence is preserved as
// absence with null metrics — never silently converted to zero.
export function comparePeriods<P extends number | null = number>(
  currentRows: AnalyticsRow<P>[],
  baselineRows: AnalyticsRow<P>[],
  orderBy: CompareOrder = "deltaClicks",
  direction: "asc" | "desc" = "asc"
): Comparison<P> {
  const keyOf = (r: AnalyticsRow<P>): string => r.keys.join(String.fromCharCode(0));
  const toMetrics = (r: AnalyticsRow<P>): Metrics<P> => ({
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
  });
  const current = new Map(currentRows.map((r) => [keyOf(r), toMetrics(r)]));
  const baseline = new Map(baselineRows.map((r) => [keyOf(r), toMetrics(r)]));
  const compared: ComparedRow<P>[] = [];
  const notObservedInCurrent: ComparedRow<P>[] = [];
  const notObservedInBaseline: ComparedRow<P>[] = [];
  for (const [key, c] of current) {
    const b = baseline.get(key) ?? null;
    const row = comparePair(key, c, b);
    if (row.observation === "observed_in_both") compared.push(row);
    else notObservedInBaseline.push(row);
  }
  for (const [key, b] of baseline) {
    if (!current.has(key)) notObservedInCurrent.push(comparePair(key, null, b));
  }
  const dir = direction === "asc" ? 1 : -1;
  compared.sort((a, b) => {
    const av = a[orderBy];
    const bv = b[orderBy];
    if (av !== bv) {
      if (av === null) return 1;
      if (bv === null) return -1;
      return (av - bv) * dir;
    }
    return a.key === b.key ? 0 : a.key < b.key ? -1 : 1;
  });
  return { compared, notObservedInCurrent, notObservedInBaseline };
}

export interface Totals {
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
}

// A positive number of impressions without a position makes the average unknown.
export function addPositionWeight(weight: number | null, row: ObservedRow | PerformanceRow): number | null {
  if (weight === null || row.impressions === 0) return weight;
  return row.position == null ? null : weight + row.position * row.impressions;
}

// Totals come from sums, never from averaging ratios: CTR is sum(clicks) /
// sum(impressions), position is impression-weighted. Null denominator → null.
export function sumTotals(rows: (PerformanceRow | ObservedRow)[]): Totals {
  let clicks = 0;
  let impressions = 0;
  let posWeight: number | null = 0;
  for (const r of rows) {
    clicks += r.clicks;
    impressions += r.impressions;
    posWeight = addPositionWeight(posWeight, r);
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : null,
    position: impressions > 0 && posWeight !== null ? posWeight / impressions : null,
  };
}

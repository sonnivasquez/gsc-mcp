// Compile-only consumer of the published declarations. Never calls Google.
import type { AnalyticsQuery, AnalyticsRow, PerformanceRow, FetchGscDataSource, QueryResult } from "../dist/gsc/client.js";
import { comparePeriods } from "../dist/gsc/compare.js";
import { detectCannibalization } from "../dist/gsc/cannibalization.js";
import { gscComparePeriods, gscDetectCannibalization, gscPerformanceOverview, type CompareInput, type CannibalizationInput } from "../dist/gsc/tools.js";

export async function contract(ds: FetchGscDataSource, rows: AnalyticsRow[]) {
  const siteUrl = "sc-domain:example.com";
  const input = { siteUrl, searchType: "web", preset: "last_7_days" } as const;
  const query: AnalyticsQuery = {
    startDate: "2026-07-01", endDate: "2026-07-07", searchType: "web", dimensions: ["page"],
  };
  const raw: Promise<QueryResult<PerformanceRow>> = ds.queryAnalytics(siteUrl, query);
  const web: Promise<QueryResult> = ds.queryRankedAnalytics(siteUrl, query);
  const rank: number = comparePeriods(rows, rows).compared[0].current!.position;
  const candidateRank: number = detectCannibalization(rows)[0].pages[0].position;
  const timeline: PerformanceRow[] = (await gscPerformanceOverview(input)).data!.timeline!;
  const pageRank: number = (await gscDetectCannibalization(input)).data!.candidates[0].pages[0].position;
  const cmp = (await gscComparePeriods({ ...input, dimension: "page" })).data!;
  if ("compared" in cmp) {
    const comparedRank: number = cmp.compared[0].baseline!.position;
  }
  const discover = await ds.queryAnalytics(siteUrl, { ...query, searchType: "discover" });
  // @ts-expect-error A positionless surface requires an explicit guard.
  const unknownRank: number = discover.rows[0].position;
  const ai = await ds.queryAnalytics(siteUrl, { ...query, scope: "generativeAi" });
  // @ts-expect-error AI performance has no ranking.
  const aiRank: number = ai.rows[0].position;
  const news = await gscPerformanceOverview({ ...input, searchType: "googleNews" });
  // @ts-expect-error Position is also optional on the Google News timeline.
  const newsRank: number = news.data!.timeline![0].position;
}

export async function dynamicSearch(cmpInput: CompareInput, cannInput: CannibalizationInput) {
  const result = (await gscComparePeriods(cmpInput)).data!;
  if ("compared" in result) {
    // @ts-expect-error The surface may be Discover or Google News.
    result.compared[0].current!.position.toFixed(1);
  } else {
    const clicksReason: "ZERO_BASELINE" | undefined = result.deltaClicksPctReason;
    const impressionsReason: "ZERO_BASELINE" | undefined = result.deltaImpressionsPctReason;
    // @ts-expect-error Missing periods have no measured change.
    result.deltaClicks.toFixed(1);
  }
  const candidate = (await gscDetectCannibalization(cannInput)).data!.candidates[0];
  // @ts-expect-error The surface may be positionless.
  candidate.pages[0].position.toFixed(1);
  const ai = { siteUrl: "sc-domain:example.com", scope: "generativeAi" } as const;
  // @ts-expect-error Only raw Search Analytics supports this scope.
  await gscComparePeriods({ ...ai, dimension: "page" });
  // @ts-expect-error An existing variable with an unsupported scope is also invalid.
  await gscDetectCannibalization(ai);
}

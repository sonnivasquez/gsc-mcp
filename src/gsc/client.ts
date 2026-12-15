import { isPlatformProperty } from "../setup/properties.js";
import { z } from "zod";
import { withAbort } from "../fetch-guard.js";
import { tokenForRequest } from "../auth-provider.js";
import type { AuthProvider, SitesListEntry } from "../auth-provider.js";
import { isAllowAllAllowlist, isInspectionUrlForProperty } from "../profiles.js";
import { RequestBudget } from "./budget.js";
import { assertSearchAnalyticsRules, hasAveragePosition, type AnalyticsFilterList, type AnalyticsScope } from "./analytics-rules.js";
import { GscError, propertyNotAllowed, throwForResponse, throwForTransport } from "./errors.js";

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

// AI, Discover and Google News omit position. Ranking analyses require it.
export type PerformanceRow = Omit<AnalyticsRow, "position"> & { position?: number };
export interface QueryResult<Row extends PerformanceRow = AnalyticsRow> {
  rows: Row[];
  pagesFetched: number;
  truncated: boolean;
  upstreamAggregationType?: string;
  metadata?: { first_incomplete_date?: string; first_incomplete_hour?: string };
}

// Composed analyses represent a missing ranking explicitly. Raw analytics
// rows continue to omit the field for reports that have no average position.
export type ObservedRow = AnalyticsRow<number | null>;
export type ObservedResult = Omit<QueryResult, "rows"> & { rows: ObservedRow[] };
export type PositionlessSearch = { searchType: "discover" | "googleNews" } | { scope: "generativeAi" };

export type SiteEntry = SitesListEntry;

export interface SitemapEntry {
  path: string;
  lastSubmitted: string | null;
  warnings: number;
  errors: number;
}

const WEBMASTERS = "https://www.googleapis.com/webmasters/v3/sites";
const INSPECTION = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";

const MAX_PAGE = 25_000;

// Provider responses are parsed once, here, with zod. Parse failures carry
// field paths only — never received values, which may hold user queries.
// Accept actual numbers and the numeric strings returned by some Google
// endpoints. Coercing null, booleans or blank strings invents observations.
const metric = z.union([z.number(), z.string().trim().min(1).pipe(z.coerce.number())]);
const AnalyticsRowSchema = z.object({
  keys: z.array(z.string()).default([]),
  clicks: metric,
  impressions: metric,
  ctr: metric,
  position: metric,
});

const SearchAnalyticsResponse = z.object({
  rows: z.array(AnalyticsRowSchema).default([]),
  responseAggregationType: z.string().optional(),
  metadata: z.object({ first_incomplete_date: z.string().optional(), first_incomplete_hour: z.string().optional() }).optional(),
});

const UnrankedAnalyticsResponse = SearchAnalyticsResponse.extend({
  rows: z.array(AnalyticsRowSchema.omit({ position: true })).default([]),
});

// Keep the complete inspection payload, including future Google fields.
const InspectionResponse = z.looseObject({ inspectionResult: z.looseObject({}) });

const resourceId = z.string().refine(value => value.trim().length > 0);

// Legacy calls allow omitted fields. Explicit malformed metrics must never
// be coerced to zero, and unranked responses omit the position altogether.
const legacyRow = AnalyticsRowSchema.partial();
const legacyRanked = z.object({ rows: z.array(legacyRow).default([]) });
const legacyUnranked = z.object({ rows: z.array(legacyRow.omit({ position: true })).default([]) });

export function parseLegacyAnalytics(body: unknown, ranked: boolean): PerformanceRow[] {
  const { rows } = parseOrThrow(ranked ? legacyRanked : legacyUnranked, body, "searchAnalytics.query");
  return rows.map(row => ({
    keys: row.keys ?? [], clicks: row.clicks ?? 0, impressions: row.impressions ?? 0, ctr: row.ctr ?? 0,
    ...(ranked ? { position: "position" in row && typeof row.position === "number" ? row.position : 0 } : {}),
  }));
}

const SitesResponse = z.object({
  siteEntry: z
    .array(z.object({
      siteUrl: resourceId,
      permissionLevel: z.string().default(""),
      platformProperty: z.object({ platform: z.string(), handle: z.string().optional() }).optional(),
    }))
    .default([]),
});

const SitemapsResponse = z.object({
  sitemap: z
    .array(
      z.object({
        path: resourceId,
        lastSubmitted: z.string().optional(),
        warnings: metric.default(0),
        errors: metric.default(0),
      })
    )
    .default([]),
});

function parseOrThrow<S extends z.ZodTypeAny>(schema: S, body: unknown, op: string): z.output<S> {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  const paths = parsed.error.issues.slice(0, 8).map((i) => i.path.join(".")).join(", ");
  throw new GscError("UPSTREAM_SCHEMA_CHANGED", `${op} response shape changed (fields: ${paths || "root"})`);
}

// The AuthProvider surfaces plain Errors with a CODE prefix; the envelope
// needs typed errors, so the adapter translates at its boundary.
function authFailure(err: unknown): never {
  const message = err instanceof Error ? err.message : String(err);
  if (message.startsWith("AUTH_SESSION_MISMATCH:")) {
    throw new GscError("AUTH_SESSION_MISMATCH", "No session matches this OAuth client and access mode.", {
      suggestedAction: "Check the OAuth client and GSC_ACCESS_MODE, then run `gsc auth login` for this configuration.",
    });
  }
  const expired = message.startsWith("REAUTH_REQUIRED");
  throw new GscError(expired ? "AUTH_EXPIRED" : "AUTH_REQUIRED", "No usable Google session.", {
    suggestedAction: "run `gsc auth login` in a terminal",
  });
}

export interface DataSourceOpts {
  budget?: RequestBudget;
  fetchImpl?: typeof fetch;
  // null = unenforced (tests). serve passes the instance allowlist.
  allowlist?: string[] | null;
  timeoutMs?: number;
  deadline?: number;
  signal?: AbortSignal;
}
// Fetch-based Search Console reader. Readonly by construction: only
// GET/POST-query endpoints exist here, and the scope tier comes from the
// provider (readonly unless explicitly full).
export class FetchGscDataSource {
  private readonly budget: RequestBudget;
  private readonly fetchImpl: typeof fetch;
  private readonly allowlist: string[] | null;
  private readonly timeoutMs: number | undefined;
  private readonly deadline?: number;
  private readonly signal?: AbortSignal;
  private dataAttempts = 0;

  constructor(
    private readonly provider: AuthProvider,
    opts: DataSourceOpts = {}
  ) {
    this.budget = opts.budget ?? new RequestBudget();
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.allowlist = opts.allowlist ?? null;
    this.timeoutMs = opts.timeoutMs;
    this.deadline = opts.deadline;
    this.signal = opts.signal;
  }

  get dataAttemptsUsed(): number {
    return this.dataAttempts;
  }

  private checkSite(siteUrl: string): void {
    if (this.allowlist === null) return;
    // Explicit allow-all opt-in covers every current + future property.
    if (isAllowAllAllowlist(this.allowlist)) return;
    if (!this.allowlist.includes(siteUrl)) {
      throw propertyNotAllowed(siteUrl, this.allowlist.length);
    }
  }

  private checkWebsite(siteUrl: string): void {
    this.checkSite(siteUrl);
    if (isPlatformProperty(siteUrl)) {
      throw new GscError("INVALID_ARGUMENT", "URL inspection and sitemaps require a website property.");
    }
  }

  private async fetchOnce(path: string, init: RequestInit, token: string, signal: AbortSignal): Promise<Response> {
    try {
      return await this.fetchImpl(path, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
        redirect: "error",
        signal,
      });
    } catch (err) {
      throwForTransport(err);
    }
  }

  private async call(path: string, init: RequestInit, op: string): Promise<unknown> {
    if (this.deadline !== undefined && Date.now() >= this.deadline) throw new GscError("REQUEST_BUDGET_EXCEEDED", "call deadline reached");
    this.budget.assertAvailable();
    if (this.signal?.aborted) throw new GscError("CANCELLED", "operation aborted");
    let token: string;
    try {
      const timeout = this.deadline === undefined ? this.timeoutMs : Math.min(this.timeoutMs ?? 15000, this.deadline - Date.now());
      token = await withAbort(tokenForRequest(this.provider, timeout, () => this.budget.recordRenewal()), this.signal);
    } catch (err) {
      if (err instanceof GscError && ["UPSTREAM_TIMEOUT", "CANCELLED", "REQUEST_BUDGET_EXCEEDED"].includes(err.code)) throw err;
      authFailure(err);
    }
    return this.budget.run(async (_attempt, signal) => {
      this.dataAttempts++;
      const response = await this.fetchOnce(path, init, token, signal);
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (!response.ok) {
        throwForResponse(response.status, response.statusText, body, response.headers);
      }
      if (body === null) {
        throw new GscError("UPSTREAM_SCHEMA_CHANGED", `${op} returned no JSON body`);
      }
      return body;
    }, {
      timeoutMs: this.deadline === undefined ? this.timeoutMs : Math.min(this.timeoutMs ?? 15000, Math.max(1, this.deadline - Date.now())),
      deadlineMs: this.deadline === undefined ? undefined : Math.max(0, this.deadline - Date.now()),
      signal: this.signal,
    });
  }

  async listSites(): Promise<SiteEntry[]> {
    const parsed = parseOrThrow(SitesResponse, await this.call(WEBMASTERS, { method: "GET" }, "sites.list"), "sites.list");
    return parsed.siteEntry;
  }

  // Position-dependent analyses must never compute a rank from an absent metric.
  async queryRankedAnalytics(siteUrl: string, q: AnalyticsQuery): Promise<QueryResult> {
    if (!hasAveragePosition(q)) {
      throw new GscError("INVALID_ARGUMENT", "This analysis requires position. Use gsc_search_analytics for unranked reports.");
    }
    return this.fetchAnalytics(siteUrl, q, SearchAnalyticsResponse);
  }

  async queryAnalytics(siteUrl: string, q: AnalyticsQuery): Promise<QueryResult<PerformanceRow>> {
    return this.fetchAnalytics(siteUrl, q, hasAveragePosition(q) ? SearchAnalyticsResponse : UnrankedAnalyticsResponse);
  }

  private async fetchAnalytics<Row extends PerformanceRow>(
    siteUrl: string, q: AnalyticsQuery,
    schema: z.ZodType<Pick<QueryResult<Row>, "rows" | "metadata"> & { responseAggregationType?: string }>,
  ): Promise<QueryResult<Row>> {
    this.checkSite(siteUrl);
    assertSearchAnalyticsRules(q);
    const dimensionFilterGroups = q.filters?.length || q.filterLists?.length
      ? [{
          filters: q.filters?.length ? q.filters.map(({ dimension, operator, expression }) => ({
            dimension,
            operator,
            expression,
          })) : undefined,
          filterLists: q.filterLists,
        }]
      : undefined;
    const pageSize = Math.min(q.rowLimit ?? MAX_PAGE, MAX_PAGE);
    const maxFetch = q.maxFetchRows ?? 5_000;
    if (!Number.isInteger(pageSize) || pageSize < 1) {
      throw new GscError("INVALID_ARGUMENT", "rowLimit must be a positive integer");
    }
    if (!Number.isInteger(maxFetch) || maxFetch < 1 || maxFetch > 50_000) {
      throw new GscError("INVALID_ARGUMENT", "maxFetchRows must be an integer between 1 and 50000");
    }
    const rows: Row[] = [];
    let startRow = 0;
    let pagesFetched = 0;
    let upstreamAggregationType: string | undefined;
    let metadata: QueryResult["metadata"];
    for (;;) {
      // A single extra row distinguishes a short page ending exactly at the
      // cap from a truncated result. Never store more than the requested cap.
      const requested = Math.min(pageSize, maxFetch - rows.length + 1);
      const body = await this.call(
        `${WEBMASTERS}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
        {
          method: "POST",
          body: JSON.stringify({
            startDate: q.startDate,
            endDate: q.endDate,
            dimensions: q.dimensions,
            dimensionFilterGroups,
            type: q.searchType ?? "web",
            scope: q.scope,
            ...(q.aggregationType ? { aggregationType: q.aggregationType } : {}),
            dataState: q.dataState ?? "final",
            rowLimit: requested,
            startRow,
          }),
        },
        "searchAnalytics.query"
      );
      const parsed = parseOrThrow(schema, body, "searchAnalytics.query");
      const page = parsed.rows;
      if (q.dimensions.length && page.some(row => row.keys.length !== q.dimensions.length || row.keys.some(key => !key.trim()))) {
        throw new GscError("UPSTREAM_SCHEMA_CHANGED", "searchAnalytics.query response has invalid dimension keys.");
      }
      upstreamAggregationType = parsed.responseAggregationType ?? upstreamAggregationType;
      if (parsed.metadata) {
        metadata ??= {};
        for (const key of ["first_incomplete_date", "first_incomplete_hour"] as const) {
          const value = parsed.metadata[key];
          if (value && (!metadata[key] || (key === "first_incomplete_hour" ? Date.parse(value) < Date.parse(metadata[key]!) : value < metadata[key]!))) metadata[key] = value;
        }
      }
      pagesFetched++;
      const room = maxFetch - rows.length;
      if (room <= 0) return { rows, pagesFetched, truncated: true, upstreamAggregationType, metadata };
      rows.push(...page.slice(0, room));
      if (page.length < requested) return { rows, pagesFetched, truncated: page.length > room, upstreamAggregationType, metadata };
      if (rows.length >= maxFetch) return { rows, pagesFetched, truncated: true, upstreamAggregationType, metadata };
      startRow += requested;
    }
  }

  async inspectUrl(siteUrl: string, inspectionUrl: string, languageCode?: string): Promise<unknown> {
    this.checkWebsite(siteUrl);
    if (!isInspectionUrlForProperty(inspectionUrl, siteUrl)) {
      throw new GscError("INVALID_ARGUMENT", "Inspection requires an HTTP(S) URL within the selected property.");
    }
    const result = await this.call(
      INSPECTION,
      {
        method: "POST",
        body: JSON.stringify({ inspectionUrl, siteUrl, ...(languageCode ? { languageCode } : {}) }),
      },
      "urlInspection.index.inspect"
    );
    return parseOrThrow(InspectionResponse, result, "urlInspection.index.inspect");
  }

  async listSitemaps(siteUrl: string): Promise<SitemapEntry[]> {
    this.checkWebsite(siteUrl);
    const parsed = parseOrThrow(
      SitemapsResponse,
      await this.call(`${WEBMASTERS}/${encodeURIComponent(siteUrl)}/sitemaps`, { method: "GET" }, "sitemaps.list"),
      "sitemaps.list"
    );
    return parsed.sitemap.map((s) => ({
      path: s.path,
      lastSubmitted: s.lastSubmitted ?? null,
      warnings: s.warnings,
      errors: s.errors,
    }));
  }
}

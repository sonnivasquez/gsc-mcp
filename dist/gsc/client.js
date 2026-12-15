"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FetchGscDataSource = void 0;
exports.parseLegacyAnalytics = parseLegacyAnalytics;
const properties_js_1 = require("../setup/properties.js");
const zod_1 = require("zod");
const fetch_guard_js_1 = require("../fetch-guard.js");
const auth_provider_js_1 = require("../auth-provider.js");
const profiles_js_1 = require("../profiles.js");
const budget_js_1 = require("./budget.js");
const analytics_rules_js_1 = require("./analytics-rules.js");
const errors_js_1 = require("./errors.js");
const WEBMASTERS = "https://www.googleapis.com/webmasters/v3/sites";
const INSPECTION = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const MAX_PAGE = 25_000;
// Provider responses are parsed once, here, with zod. Parse failures carry
// field paths only — never received values, which may hold user queries.
// Accept actual numbers and the numeric strings returned by some Google
// endpoints. Coercing null, booleans or blank strings invents observations.
const metric = zod_1.z.union([zod_1.z.number(), zod_1.z.string().trim().min(1).pipe(zod_1.z.coerce.number())]);
const AnalyticsRowSchema = zod_1.z.object({
    keys: zod_1.z.array(zod_1.z.string()).default([]),
    clicks: metric,
    impressions: metric,
    ctr: metric,
    position: metric,
});
const SearchAnalyticsResponse = zod_1.z.object({
    rows: zod_1.z.array(AnalyticsRowSchema).default([]),
    responseAggregationType: zod_1.z.string().optional(),
    metadata: zod_1.z.object({ first_incomplete_date: zod_1.z.string().optional(), first_incomplete_hour: zod_1.z.string().optional() }).optional(),
});
const UnrankedAnalyticsResponse = SearchAnalyticsResponse.extend({
    rows: zod_1.z.array(AnalyticsRowSchema.omit({ position: true })).default([]),
});
// Keep the complete inspection payload, including future Google fields.
const InspectionResponse = zod_1.z.looseObject({ inspectionResult: zod_1.z.looseObject({}) });
const resourceId = zod_1.z.string().refine(value => value.trim().length > 0);
// Legacy calls allow omitted fields. Explicit malformed metrics must never
// be coerced to zero, and unranked responses omit the position altogether.
const legacyRow = AnalyticsRowSchema.partial();
const legacyRanked = zod_1.z.object({ rows: zod_1.z.array(legacyRow).default([]) });
const legacyUnranked = zod_1.z.object({ rows: zod_1.z.array(legacyRow.omit({ position: true })).default([]) });
function parseLegacyAnalytics(body, ranked) {
    const { rows } = parseOrThrow(ranked ? legacyRanked : legacyUnranked, body, "searchAnalytics.query");
    return rows.map(row => ({
        keys: row.keys ?? [], clicks: row.clicks ?? 0, impressions: row.impressions ?? 0, ctr: row.ctr ?? 0,
        ...(ranked ? { position: "position" in row && typeof row.position === "number" ? row.position : 0 } : {}),
    }));
}
const SitesResponse = zod_1.z.object({
    siteEntry: zod_1.z
        .array(zod_1.z.object({
        siteUrl: resourceId,
        permissionLevel: zod_1.z.string().default(""),
        platformProperty: zod_1.z.object({ platform: zod_1.z.string(), handle: zod_1.z.string().optional() }).optional(),
    }))
        .default([]),
});
const SitemapsResponse = zod_1.z.object({
    sitemap: zod_1.z
        .array(zod_1.z.object({
        path: resourceId,
        lastSubmitted: zod_1.z.string().optional(),
        warnings: metric.default(0),
        errors: metric.default(0),
    }))
        .default([]),
});
function parseOrThrow(schema, body, op) {
    const parsed = schema.safeParse(body);
    if (parsed.success)
        return parsed.data;
    const paths = parsed.error.issues.slice(0, 8).map((i) => i.path.join(".")).join(", ");
    throw new errors_js_1.GscError("UPSTREAM_SCHEMA_CHANGED", `${op} response shape changed (fields: ${paths || "root"})`);
}
// The AuthProvider surfaces plain Errors with a CODE prefix; the envelope
// needs typed errors, so the adapter translates at its boundary.
function authFailure(err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("AUTH_SESSION_MISMATCH:")) {
        throw new errors_js_1.GscError("AUTH_SESSION_MISMATCH", "No session matches this OAuth client and access mode.", {
            suggestedAction: "Check the OAuth client and GSC_ACCESS_MODE, then run `gsc auth login` for this configuration.",
        });
    }
    const expired = message.startsWith("REAUTH_REQUIRED");
    throw new errors_js_1.GscError(expired ? "AUTH_EXPIRED" : "AUTH_REQUIRED", "No usable Google session.", {
        suggestedAction: "run `gsc auth login` in a terminal",
    });
}
// Fetch-based Search Console reader. Readonly by construction: only
// GET/POST-query endpoints exist here, and the scope tier comes from the
// provider (readonly unless explicitly full).
class FetchGscDataSource {
    provider;
    budget;
    fetchImpl;
    allowlist;
    timeoutMs;
    deadline;
    signal;
    dataAttempts = 0;
    constructor(provider, opts = {}) {
        this.provider = provider;
        this.budget = opts.budget ?? new budget_js_1.RequestBudget();
        this.fetchImpl = opts.fetchImpl ?? fetch;
        this.allowlist = opts.allowlist ?? null;
        this.timeoutMs = opts.timeoutMs;
        this.deadline = opts.deadline;
        this.signal = opts.signal;
    }
    get dataAttemptsUsed() {
        return this.dataAttempts;
    }
    checkSite(siteUrl) {
        if (this.allowlist === null)
            return;
        // Explicit allow-all opt-in covers every current + future property.
        if ((0, profiles_js_1.isAllowAllAllowlist)(this.allowlist))
            return;
        if (!this.allowlist.includes(siteUrl)) {
            throw (0, errors_js_1.propertyNotAllowed)(siteUrl, this.allowlist.length);
        }
    }
    checkWebsite(siteUrl) {
        this.checkSite(siteUrl);
        if ((0, properties_js_1.isPlatformProperty)(siteUrl)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "URL inspection and sitemaps require a website property.");
        }
    }
    async fetchOnce(path, init, token, signal) {
        try {
            return await this.fetchImpl(path, {
                ...init,
                headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
                redirect: "error",
                signal,
            });
        }
        catch (err) {
            (0, errors_js_1.throwForTransport)(err);
        }
    }
    async call(path, init, op) {
        if (this.deadline !== undefined && Date.now() >= this.deadline)
            throw new errors_js_1.GscError("REQUEST_BUDGET_EXCEEDED", "call deadline reached");
        this.budget.assertAvailable();
        if (this.signal?.aborted)
            throw new errors_js_1.GscError("CANCELLED", "operation aborted");
        let token;
        try {
            const timeout = this.deadline === undefined ? this.timeoutMs : Math.min(this.timeoutMs ?? 15000, this.deadline - Date.now());
            token = await (0, fetch_guard_js_1.withAbort)((0, auth_provider_js_1.tokenForRequest)(this.provider, timeout, () => this.budget.recordRenewal()), this.signal);
        }
        catch (err) {
            if (err instanceof errors_js_1.GscError && ["UPSTREAM_TIMEOUT", "CANCELLED", "REQUEST_BUDGET_EXCEEDED"].includes(err.code))
                throw err;
            authFailure(err);
        }
        return this.budget.run(async (_attempt, signal) => {
            this.dataAttempts++;
            const response = await this.fetchOnce(path, init, token, signal);
            let body = null;
            try {
                body = await response.json();
            }
            catch {
                body = null;
            }
            if (!response.ok) {
                (0, errors_js_1.throwForResponse)(response.status, response.statusText, body, response.headers);
            }
            if (body === null) {
                throw new errors_js_1.GscError("UPSTREAM_SCHEMA_CHANGED", `${op} returned no JSON body`);
            }
            return body;
        }, {
            timeoutMs: this.deadline === undefined ? this.timeoutMs : Math.min(this.timeoutMs ?? 15000, Math.max(1, this.deadline - Date.now())),
            deadlineMs: this.deadline === undefined ? undefined : Math.max(0, this.deadline - Date.now()),
            signal: this.signal,
        });
    }
    async listSites() {
        const parsed = parseOrThrow(SitesResponse, await this.call(WEBMASTERS, { method: "GET" }, "sites.list"), "sites.list");
        return parsed.siteEntry;
    }
    // Position-dependent analyses must never compute a rank from an absent metric.
    async queryRankedAnalytics(siteUrl, q) {
        if (!(0, analytics_rules_js_1.hasAveragePosition)(q)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "This analysis requires position. Use gsc_search_analytics for unranked reports.");
        }
        return this.fetchAnalytics(siteUrl, q, SearchAnalyticsResponse);
    }
    async queryAnalytics(siteUrl, q) {
        return this.fetchAnalytics(siteUrl, q, (0, analytics_rules_js_1.hasAveragePosition)(q) ? SearchAnalyticsResponse : UnrankedAnalyticsResponse);
    }
    async fetchAnalytics(siteUrl, q, schema) {
        this.checkSite(siteUrl);
        (0, analytics_rules_js_1.assertSearchAnalyticsRules)(q);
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
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "rowLimit must be a positive integer");
        }
        if (!Number.isInteger(maxFetch) || maxFetch < 1 || maxFetch > 50_000) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "maxFetchRows must be an integer between 1 and 50000");
        }
        const rows = [];
        let startRow = 0;
        let pagesFetched = 0;
        let upstreamAggregationType;
        let metadata;
        for (;;) {
            // A single extra row distinguishes a short page ending exactly at the
            // cap from a truncated result. Never store more than the requested cap.
            const requested = Math.min(pageSize, maxFetch - rows.length + 1);
            const body = await this.call(`${WEBMASTERS}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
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
            }, "searchAnalytics.query");
            const parsed = parseOrThrow(schema, body, "searchAnalytics.query");
            const page = parsed.rows;
            if (q.dimensions.length && page.some(row => row.keys.length !== q.dimensions.length || row.keys.some(key => !key.trim()))) {
                throw new errors_js_1.GscError("UPSTREAM_SCHEMA_CHANGED", "searchAnalytics.query response has invalid dimension keys.");
            }
            upstreamAggregationType = parsed.responseAggregationType ?? upstreamAggregationType;
            if (parsed.metadata) {
                metadata ??= {};
                for (const key of ["first_incomplete_date", "first_incomplete_hour"]) {
                    const value = parsed.metadata[key];
                    if (value && (!metadata[key] || (key === "first_incomplete_hour" ? Date.parse(value) < Date.parse(metadata[key]) : value < metadata[key])))
                        metadata[key] = value;
                }
            }
            pagesFetched++;
            const room = maxFetch - rows.length;
            if (room <= 0)
                return { rows, pagesFetched, truncated: true, upstreamAggregationType, metadata };
            rows.push(...page.slice(0, room));
            if (page.length < requested)
                return { rows, pagesFetched, truncated: page.length > room, upstreamAggregationType, metadata };
            if (rows.length >= maxFetch)
                return { rows, pagesFetched, truncated: true, upstreamAggregationType, metadata };
            startRow += requested;
        }
    }
    async inspectUrl(siteUrl, inspectionUrl, languageCode) {
        this.checkWebsite(siteUrl);
        if (!(0, profiles_js_1.isInspectionUrlForProperty)(inspectionUrl, siteUrl)) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "Inspection requires an HTTP(S) URL within the selected property.");
        }
        const result = await this.call(INSPECTION, {
            method: "POST",
            body: JSON.stringify({ inspectionUrl, siteUrl, ...(languageCode ? { languageCode } : {}) }),
        }, "urlInspection.index.inspect");
        return parseOrThrow(InspectionResponse, result, "urlInspection.index.inspect");
    }
    async listSitemaps(siteUrl) {
        this.checkWebsite(siteUrl);
        const parsed = parseOrThrow(SitemapsResponse, await this.call(`${WEBMASTERS}/${encodeURIComponent(siteUrl)}/sitemaps`, { method: "GET" }, "sitemaps.list"), "sitemaps.list");
        return parsed.sitemap.map((s) => ({
            path: s.path,
            lastSubmitted: s.lastSubmitted ?? null,
            warnings: s.warnings,
            errors: s.errors,
        }));
    }
}
exports.FetchGscDataSource = FetchGscDataSource;

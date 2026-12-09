"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FetchGscDataSource = void 0;
const properties_js_1 = require("../setup/properties.js");
const zod_1 = require("zod");
const fetch_guard_js_1 = require("../fetch-guard.js");
const profiles_js_1 = require("../profiles.js");
const budget_js_1 = require("./budget.js");
const analytics_rules_js_1 = require("./analytics-rules.js");
const errors_js_1 = require("./errors.js");
const WEBMASTERS = "https://www.googleapis.com/webmasters/v3/sites";
const INSPECTION = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const MAX_PAGE = 25_000;
// Provider responses are parsed once, here, with zod. Parse failures carry
// field paths only — never received values, which may hold user queries.
const AnalyticsRowSchema = zod_1.z.object({
    keys: zod_1.z.array(zod_1.z.string()).default([]),
    clicks: zod_1.z.coerce.number(),
    impressions: zod_1.z.coerce.number(),
    ctr: zod_1.z.coerce.number(),
    position: zod_1.z.coerce.number(),
});
const SearchAnalyticsResponse = zod_1.z.object({
    rows: zod_1.z.array(AnalyticsRowSchema).default([]),
    responseAggregationType: zod_1.z.string().optional(),
    metadata: zod_1.z.object({ first_incomplete_date: zod_1.z.string().optional(), first_incomplete_hour: zod_1.z.string().optional() }).optional(),
});
const UnrankedAnalyticsResponse = SearchAnalyticsResponse.extend({
    rows: zod_1.z.array(AnalyticsRowSchema.omit({ position: true })).default([]),
});
const SitesResponse = zod_1.z.object({
    siteEntry: zod_1.z
        .array(zod_1.z.object({
        siteUrl: zod_1.z.string().default(""),
        permissionLevel: zod_1.z.string().default(""),
        platformProperty: zod_1.z.object({ platform: zod_1.z.string(), handle: zod_1.z.string().optional() }).optional(),
    }))
        .default([]),
});
const SitemapsResponse = zod_1.z.object({
    sitemap: zod_1.z
        .array(zod_1.z.object({
        path: zod_1.z.string().default(""),
        lastSubmitted: zod_1.z.string().optional(),
        warnings: zod_1.z.coerce.number().default(0),
        errors: zod_1.z.coerce.number().default(0),
    }))
        .default([]),
});
function parseOrThrow(schema, body, op) {
    const parsed = schema.safeParse(body);
    if (parsed.success)
        return parsed.data;
    const paths = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new errors_js_1.GscError("UPSTREAM_SCHEMA_CHANGED", `${op} response shape changed (fields: ${paths || "root"})`);
}
function errorDetail(body) {
    if (typeof body === "object" && body !== null && "error" in body) {
        const nested = body.error;
        if (typeof nested === "object" && nested !== null && "message" in nested && typeof nested.message === "string") {
            return nested.message.slice(0, 300);
        }
    }
    return "provider error";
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
    throw new errors_js_1.GscError(expired ? "AUTH_EXPIRED" : "AUTH_REQUIRED", message, {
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
        let token;
        try {
            token = this.signal
                ? await (0, fetch_guard_js_1.withAbort)(this.provider.getAccessToken(), this.signal)
                : await this.provider.getAccessToken();
        }
        catch (err) {
            authFailure(err);
            throw new errors_js_1.GscError("AUTH_REQUIRED", "unreachable");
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
                (0, errors_js_1.throwForResponse)(response.status, response.statusText, errorDetail(body), response.headers);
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
        const rows = [];
        let startRow = 0;
        let pagesFetched = 0;
        let upstreamAggregationType;
        let metadata;
        for (;;) {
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
                    rowLimit: pageSize,
                    startRow,
                }),
            }, "searchAnalytics.query");
            const parsed = parseOrThrow(schema, body, "searchAnalytics.query");
            const page = parsed.rows;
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
            if (page.length < pageSize)
                return { rows, pagesFetched, truncated: page.length > room, upstreamAggregationType, metadata };
            if (rows.length >= maxFetch)
                return { rows, pagesFetched, truncated: true, upstreamAggregationType, metadata };
            startRow += pageSize;
        }
    }
    async inspectUrl(siteUrl, inspectionUrl, languageCode) {
        this.checkWebsite(siteUrl);
        return this.call(INSPECTION, {
            method: "POST",
            body: JSON.stringify({ inspectionUrl, siteUrl, ...(languageCode ? { languageCode } : {}) }),
        }, "urlInspection.index.inspect");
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

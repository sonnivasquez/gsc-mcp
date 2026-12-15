"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDateRange = getDateRange;
exports.getPriorDateRange = getPriorDateRange;
exports.fetchAllRows = fetchAllRows;
const auth_js_1 = require("./auth.js");
const profiles_js_1 = require("./profiles.js");
const client_js_1 = require("./gsc/client.js");
const periods_js_1 = require("./gsc/periods.js");
const errors_js_1 = require("./gsc/errors.js");
const analytics_rules_js_1 = require("./gsc/analytics-rules.js");
function phrase(parts) {
    return parts.join("");
}
// The legacy tool ends yesterday in Search Console's time zone.
// Shift calendar days in UTC so daylight-saving changes cannot skew a window.
function getDateRange(days, now = new Date()) {
    if (!Number.isSafeInteger(days) || days < 1) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "days must be a positive integer.");
    }
    const today = (0, periods_js_1.pacificDay)(now);
    const day = { startDate: today, endDate: today };
    return { startDate: (0, periods_js_1.shiftDays)(day, -days).startDate, endDate: (0, periods_js_1.shiftDays)(day, -1).endDate };
}
function getPriorDateRange(days, now = new Date()) {
    return (0, periods_js_1.shiftDays)(getDateRange(days, now), -days);
}
function budgetExceeded(limit) {
    return new errors_js_1.GscError("REQUEST_BUDGET_EXCEEDED", phrase([
        "GenAI pull exceeded ",
        String(limit),
        " rows; narrow `days` and retry ",
        "(no partial data returned)",
    ]), { suggestedAction: phrase(["narrow `days` to a smaller window ", "and retry"]) });
}
function requestBody(params, startRow, pageSize) {
    const body = {
        startDate: params.startDate,
        endDate: params.endDate,
        dimensions: params.dimensions,
        dimensionFilterGroups: params.dimensionFilterGroups,
        rowLimit: pageSize,
        startRow,
        dataState: "all",
    };
    if (params.type)
        body.type = params.type;
    if (params.scope)
        body.scope = params.scope;
    if (params.aggregationType)
        body.aggregationType = params.aggregationType;
    return body;
}
async function fetchAllRows(params, siteUrlOverride, clientOverride) {
    (0, analytics_rules_js_1.assertSearchAnalyticsRules)(params);
    const siteUrl = (0, auth_js_1.resolveSiteUrl)(siteUrlOverride);
    (0, profiles_js_1.assertSiteAllowed)(siteUrl);
    const pageSize = params.rowLimit ?? 25000;
    const cap = params.maxTotalRows;
    if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 25000 ||
        (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1))) {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "rowLimit must be 1–25000 and maxTotalRows must be a positive integer.");
    }
    const client = clientOverride ?? (await (0, auth_js_1.getSearchConsoleClient)());
    const ranked = (0, analytics_rules_js_1.hasAveragePosition)(params);
    const collected = [];
    for (;;) {
        const startRow = collected.length;
        const requested = cap === undefined ? pageSize : Math.min(pageSize, cap - startRow + 1);
        const response = await client.searchanalytics.query({
            siteUrl, requestBody: requestBody(params, startRow, requested),
        }).catch((error) => {
            const failure = error?.response;
            if (typeof failure?.status === "number") {
                (0, errors_js_1.throwForResponse)(failure.status, "", failure.data, new Headers());
            }
            throw new errors_js_1.GscError("UPSTREAM_ERROR", "Google did not return Search Analytics data.");
        });
        const page = (0, client_js_1.parseLegacyAnalytics)(response.data, ranked);
        if (cap !== undefined && (startRow + page.length > cap ||
            (startRow + page.length === cap && page.length >= requested))) {
            throw budgetExceeded(cap);
        }
        collected.push(...page);
        if (page.length < requested)
            return collected;
    }
}

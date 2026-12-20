"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.version = exports.client = exports.MAX_COUNTS = exports.MAX_COUNTS_BYTES = void 0;
exports.isoWeek = isoWeek;
exports.parseCountsV1 = parseCountsV1;
// Shared wire contract only. No environment, storage, SDK or network access.
const zod_1 = require("zod");
exports.MAX_COUNTS_BYTES = 2048;
exports.MAX_COUNTS = 8;
exports.client = zod_1.z.enum(["claude_desktop", "claude_code", "cursor", "codex", "vscode", "opencode", "other"]);
const origin = zod_1.z.enum(["new", "existing", "reactivated", "unknown"]);
exports.version = zod_1.z.string().max(32).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const period = zod_1.z.string().max(10);
const count = zod_1.z.discriminatedUnion("metric", [
    zod_1.z.strictObject({ metric: zod_1.z.literal("first_seen"), period, origin }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("connected_day"), period }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("active_day"), period }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("active_week"), period }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("active_month"), period }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("active_client_week"), period, client: exports.client }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("active_version_week"), period, version: exports.version }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("updated_week"), period, version: exports.version }),
    zod_1.z.strictObject({ metric: zod_1.z.literal("activated_7d"), period }),
]);
const batch = zod_1.z.strictObject({
    schema: zod_1.z.literal(1),
    installation_id: zod_1.z.string().length(64).regex(/^[0-9a-f]+$/),
    counts: zod_1.z.array(count).min(1).max(exports.MAX_COUNTS),
});
const DAY = 86_400_000;
function isoWeek(ms) {
    // The Thursday determines the ISO week year, including at New Year.
    const date = new Date(ms);
    date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
    const year = date.getUTCFullYear();
    const week = 1 + Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / (7 * DAY));
    return year + "-W" + String(week).padStart(2, "0");
}
function inPeriod(item, ms) {
    const day = new Date(ms).toISOString().slice(0, 10);
    switch (item.metric) {
        case "connected_day":
        case "active_day":
            return item.period === day;
        case "active_month":
            return item.period === day.slice(0, 7);
        case "activated_7d":
            // The cohort is the week of enrolment, zero to six UTC days earlier.
            return item.period === isoWeek(ms) || item.period === isoWeek(ms - 6 * DAY);
        default:
            return item.period === isoWeek(ms);
    }
}
// Use the same JSON validator before transmission and after a bounded read.
// Never echo rejected input or parser diagnostics. The receiver must still
// deduplicate across batches and verify cohort eligibility separately.
function parseCountsV1(json, now, publicVersions) {
    if (json.length > exports.MAX_COUNTS_BYTES || new TextEncoder().encode(json).length > exports.MAX_COUNTS_BYTES ||
        !Number.isFinite(new Date(now).getTime()))
        return null;
    let value;
    try {
        value = JSON.parse(json);
    }
    catch {
        return null;
    }
    const parsed = batch.safeParse(value);
    if (!parsed.success)
        return null;
    const counts = parsed.data.counts;
    // Allow one second in transit at a UTC boundary, with one clock per batch.
    if (!counts.every(item => inPeriod(item, now)) && !counts.every(item => inPeriod(item, now - 1000)))
        return null;
    const seen = new Set();
    for (const item of parsed.data.counts) {
        if ("version" in item && !publicVersions.has(item.version))
            return null;
        const dimension = "client" in item ? item.client : "version" in item ? item.version : "";
        const key = [item.metric, dimension].join("/");
        if (seen.has(key))
            return null;
        seen.add(key);
    }
    return parsed.data;
}

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RETENTION_DAYS = exports.declaration = exports.PUBLIC_NOTICE = exports.version = exports.client = exports.MAX_COUNTS = exports.MAX_COUNTS_BYTES = void 0;
exports.consentDeadline = consentDeadline;
exports.isoWeek = isoWeek;
exports.parseCountsV1 = parseCountsV1;
exports.parseCountsV2 = parseCountsV2;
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
// Public batches declare the affirmative terminal choice until acknowledged.
// V1 is reserved for isolated pilot data and cannot authorize public collection.
exports.PUBLIC_NOTICE = 6;
exports.declaration = zod_1.z.strictObject({
    notice: zod_1.z.literal(exports.PUBLIC_NOTICE),
    language: zod_1.z.enum(["es", "en"]),
    action: zod_1.z.literal("opt_in"),
    accepted_day: zod_1.z.iso.date(),
});
const publicBatch = batch.extend({ schema: zod_1.z.literal(2), consent: exports.declaration.optional() });
const DAY = 86_400_000;
exports.RETENTION_DAYS = 90;
// Match the UTC day boundary used by D1 expiry and erasure suppression.
// A restored directory must never recreate a grant once its marker can expire.
function consentDeadline(at) {
    return (Math.floor(at / DAY) + exports.RETENTION_DAYS) * DAY;
}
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
function parseBatch(json, now, publicVersions, schema) {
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
    const parsed = (schema === 1 ? batch : publicBatch).safeParse(value);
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
function parseCountsV1(json, now, versions) {
    const parsed = parseBatch(json, now, versions, 1);
    return parsed?.schema === 1 ? parsed : null;
}
function parseCountsV2(json, now, versions) {
    const parsed = parseBatch(json, now, versions, 2);
    if (parsed?.schema !== 2)
        return null;
    const accepted = parsed.consent?.accepted_day;
    if (!accepted && parsed.counts.some(c => c.metric === "first_seen"))
        return null;
    if (accepted && (now >= consentDeadline(Date.parse(accepted)) || accepted > new Date(now).toISOString().slice(0, 10) ||
        parsed.counts.some(c => (c.metric === "connected_day" || c.metric === "active_day") && c.period < accepted)))
        return null;
    return parsed;
}

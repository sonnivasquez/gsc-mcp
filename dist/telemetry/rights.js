"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.report = exports.maxReportBytes = exports.maxRecords = exports.eraseProof = exports.readProof = exports.domains = void 0;
const zod_1 = require("zod");
const contract_js_1 = require("./contract.js");
// Each capability has one purpose. Only the public ID travels with counts.
exports.domains = {
    legacy: "gsc-mcp/installation/v1\0",
    access: "gsc-mcp/access/v1\0",
    installation: "gsc-mcp/installation/v2\0",
};
const secret = zod_1.z.string().regex(/^[0-9a-f]{64}$/);
exports.readProof = zod_1.z.strictObject({ access_secret: secret });
exports.eraseProof = zod_1.z.strictObject({ deletion_secret: secret, id_version: zod_1.z.literal(2).optional() });
// Both ends validate this exact projection. Never forward raw database rows,
// stored keys, free text, other installations or grouped metrics.
exports.maxRecords = 1024;
exports.maxReportBytes = 192 * 1024;
const week = zod_1.z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/);
const mark = zod_1.z.strictObject({
    day: zod_1.z.iso.date(),
    metric: zod_1.z.enum(["first_seen", "connected_day", "active_day", "active_week", "active_month",
        "active_client_week", "active_version_week", "updated_week", "activated_7d"]),
    period: zod_1.z.union([zod_1.z.iso.date(), week, zod_1.z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]),
    dimension: zod_1.z.union([zod_1.z.literal(""), contract_js_1.client, contract_js_1.version]),
    eligible: zod_1.z.union([zod_1.z.literal(0), zod_1.z.literal(1)]),
});
exports.report = zod_1.z.strictObject({
    records: zod_1.z.array(mark).max(exports.maxRecords),
    consent: contract_js_1.declaration.extend({ received_day: zod_1.z.iso.date() }).optional(),
    first_observation: zod_1.z.strictObject({
        country: zod_1.z.union([zod_1.z.literal("unknown"), zod_1.z.string().regex(/^[A-Z]{2}$/)]),
        origin: zod_1.z.enum(["new", "existing", "reactivated", "unknown"]),
    }).optional(),
});

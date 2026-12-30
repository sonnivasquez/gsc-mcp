"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseTrial = parseTrial;
exports.openAt = openAt;
const zod_1 = require("zod");
const contract_js_1 = require("./contract.js");
const seat = zod_1.z.strictObject({
    client: contract_js_1.client.exclude(["other"]),
    digest: zod_1.z.string().length(64).regex(/^[a-f0-9]+$/),
    revoked: zod_1.z.boolean(),
});
const manifest = zod_1.z.strictObject({
    start: zod_1.z.iso.datetime({ precision: 0 }),
    seats: zod_1.z.tuple([seat, seat]),
});
// Both ends compute the same exclusive deadline. A manifest cannot specify
// a different duration, add a third participant or select a country.
function parseTrial(raw) {
    try {
        const { start, seats } = manifest.parse(JSON.parse(raw));
        const [a, b] = seats;
        const from = Date.parse(start);
        if (!Number.isFinite(from) || a.client === b.client || a.digest === b.digest)
            return;
        return { from, until: from + 7 * 86_400_000, seats };
    }
    catch {
        return;
    }
}
function openAt(trial, now) {
    return now >= trial.from && now < trial.until;
}

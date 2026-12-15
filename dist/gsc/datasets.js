"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.datasets = exports.DatasetStore = void 0;
const node_crypto_1 = require("node:crypto");
const errors_js_1 = require("./errors.js");
const TTL_MS = 15 * 60_000;
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_DATASETS = 100;
function encodeCursor(datasetId, offset) {
    return Buffer.from(JSON.stringify({ datasetId, offset }), "utf8").toString("base64url");
}
function decodeCursor(cursor, ds) {
    try {
        if (cursor.length > 256 || !/^[A-Za-z0-9_-]+$/.test(cursor))
            throw new Error("bad cursor");
        const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
        // Accept the original offset-only cursors for existing clients.
        if (parsed.datasetId !== undefined && parsed.datasetId !== ds.id)
            throw new Error("wrong dataset");
        if (typeof parsed.offset !== "number" || parsed.offset < 0 || !Number.isSafeInteger(parsed.offset) || parsed.offset > ds.rows.length) {
            throw new Error("bad offset");
        }
        return parsed.offset;
    }
    catch {
        throw new errors_js_1.GscError("INVALID_ARGUMENT", "cursor is not a valid dataset cursor for this dataset");
    }
}
// Process-local navigation store: zero new Google calls while paging.
// Namespaced by profile alias: a handle from another profile is rejected,
// never served.
class DatasetStore {
    sets = new Map();
    usageBytes() {
        let total = 0;
        for (const ds of this.sets.values())
            total += ds.byteSize;
        return total;
    }
    evictExpired(now) {
        for (const [id, ds] of this.sets) {
            if (Date.parse(ds.expiresAt) <= now)
                this.sets.delete(id);
        }
    }
    evictOldestWhileOver() {
        let bytes = this.usageBytes();
        for (const [id, ds] of this.sets) {
            if (this.sets.size <= MAX_DATASETS && bytes <= MAX_BYTES)
                break;
            bytes -= ds.byteSize;
            this.sets.delete(id);
        }
    }
    create(profileAlias, columns, rows, now = Date.now(), { reservedBytes = 0, additionalColumns } = {}) {
        this.evictExpired(now);
        // Count UTF-8 bytes without materializing a second copy of the full set.
        // Reject a single oversized result before evicting any healthy datasets.
        let byteSize = 2 + Math.max(0, rows.length - 1); // brackets and commas
        for (const row of rows) {
            byteSize += Buffer.byteLength(JSON.stringify(row));
            if (byteSize + reservedBytes > MAX_BYTES) {
                throw new errors_js_1.GscError("REQUEST_BUDGET_EXCEEDED", "dataset exceeds the store limit", {
                    suggestedAction: "reduce maxFetchRows and retry",
                });
            }
        }
        const createdAt = new Date(now).toISOString();
        const ds = {
            id: (0, node_crypto_1.randomUUID)(),
            profileAlias,
            columns,
            ...(additionalColumns && { additionalColumns }),
            rows,
            createdAt,
            expiresAt: new Date(now + TTL_MS).toISOString(),
            byteSize,
        };
        this.sets.set(ds.id, ds);
        this.evictOldestWhileOver();
        return ds;
    }
    page(datasetId, profileAlias, opts = {}) {
        const ds = this.sets.get(datasetId);
        if (ds === undefined || ds.profileAlias !== profileAlias) {
            throw new errors_js_1.GscError("DATASET_NOT_FOUND", "dataset id is unknown; re-run the query explicitly", {
                suggestedAction: "re-run the originating tool call",
            });
        }
        if (Date.parse(ds.expiresAt) <= Date.now()) {
            this.sets.delete(datasetId);
            throw new errors_js_1.GscError("DATASET_EXPIRED", "dataset expired; re-run the query explicitly", {
                suggestedAction: "re-run the originating tool call",
            });
        }
        const offset = opts.cursor === undefined ? 0 : decodeCursor(opts.cursor, ds);
        const limit = opts.limit ?? 50;
        if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
            throw new errors_js_1.GscError("INVALID_ARGUMENT", "limit must be an integer between 1 and 200");
        }
        const columns = opts.columns ?? ds.columns;
        for (const c of columns) {
            if (!ds.columns.includes(c) && !ds.additionalColumns?.includes(c)) {
                throw new errors_js_1.GscError("INVALID_ARGUMENT", `column "${c}" was not in the original result`);
            }
        }
        const slice = ds.rows.slice(offset, offset + limit);
        let projected = slice.map((row) => {
            const out = {};
            for (const c of columns)
                out[c] = row[c] ?? null;
            return out;
        });
        let bytes = 0;
        projected = projected.filter((row, index) => {
            bytes += Buffer.byteLength(JSON.stringify(row), "utf8");
            return index === 0 || bytes <= 40000;
        });
        const next = offset + projected.length;
        return {
            datasetId,
            rows: projected,
            columns,
            totalRows: ds.rows.length,
            nextCursor: next < ds.rows.length ? encodeCursor(datasetId, next) : null,
            expiresAt: ds.expiresAt,
        };
    }
}
exports.DatasetStore = DatasetStore;
exports.datasets = new DatasetStore();

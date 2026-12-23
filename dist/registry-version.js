"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.REGISTRY_VERSION_CACHE_TTL_MS = exports.REGISTRY_VERSION_CACHE_FILE = exports.REGISTRY_TIMEOUT_MS = exports.REGISTRY_URL = exports.UPDATE_PACKAGE_SPEC = void 0;
exports.isStableVersion = isStableVersion;
exports.parseSemver = parseSemver;
exports.compareSemver = compareSemver;
exports.classifyRegistryError = classifyRegistryError;
exports.fetchRegistryRelease = fetchRegistryRelease;
exports.cachedRegistryLatest = cachedRegistryLatest;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const node_crypto_1 = require("node:crypto");
exports.UPDATE_PACKAGE_SPEC = "@sonnivasquez/gsc-mcp";
/** Public packument URL whose `dist-tags.latest` is the newest release. */
exports.REGISTRY_URL = `https://registry.npmjs.org/${exports.UPDATE_PACKAGE_SPEC}`;
/** Single bounded GET, same budget as the update-feed fetch. */
exports.REGISTRY_TIMEOUT_MS = 10_000;
exports.REGISTRY_VERSION_CACHE_FILE = "registry-version-cache.json";
exports.REGISTRY_VERSION_CACHE_TTL_MS = 3600 * 1000;
const STABLE_VERSION_RE = /^(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})$/;
function isStableVersion(value) {
    return typeof value === "string" && STABLE_VERSION_RE.test(value) && value === value.trim();
}
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
function versionParts(version) {
    const match = SEMVER_RE.exec(version.trim());
    if (!match)
        return null;
    const core = [Number(match[1]), Number(match[2]), Number(match[3])];
    const pre = match[4]?.split(".");
    if (!core.every(Number.isSafeInteger) || pre?.some(id => /^0\d+$/.test(id)))
        return null;
    return { core, pre };
}
/** Strict numeric semver core, or null when the string is not a version. */
function parseSemver(version) {
    return versionParts(version)?.core ?? null;
}
/** SemVer precedence including pre-release identifiers. Ignore build metadata. */
function compareSemver(a, b) {
    const left = versionParts(a);
    const right = versionParts(b);
    if (!left || !right)
        return null;
    for (let i = 0; i < 3; i++) {
        if (left.core[i] < right.core[i])
            return -1;
        if (left.core[i] > right.core[i])
            return 1;
    }
    if (!left.pre)
        return right.pre ? 1 : 0;
    if (!right.pre)
        return -1;
    for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i++) {
        const leftId = left.pre[i], rightId = right.pre[i];
        if (leftId === rightId)
            continue;
        if (leftId === undefined)
            return -1;
        if (rightId === undefined)
            return 1;
        const leftNumeric = /^\d+$/.test(leftId), rightNumeric = /^\d+$/.test(rightId);
        if (leftNumeric !== rightNumeric)
            return leftNumeric ? -1 : 1;
        if (leftNumeric && leftId.length !== rightId.length)
            return leftId.length < rightId.length ? -1 : 1;
        return leftId < rightId ? -1 : 1;
    }
    return 0;
}
/** Stable safe classification for a registry transport failure. */
function classifyRegistryError(err) {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    if (/abort|timeout|timed\s*out|ETIMEDOUT|ECONNABORTED|EAI_AGAIN/i.test(message))
        return "timeout";
    return "network_error";
}
// Only retain the minimum ranges used by this package. Unknown syntax is
// intentionally unverifiable, never interpreted as an unrestricted version.
function readEngines(value) {
    const engines = {};
    if (!value || typeof value !== "object")
        return engines;
    for (const name of ["node", "bun"]) {
        const range = value[name];
        if (typeof range !== "string" || range.length > 64)
            continue;
        const match = /^>= *(\d+(?:\.\d+){0,2})$/.exec(range.trim());
        if (!match)
            continue;
        const [major, minor = "0", patch = "0"] = match[1].split(".");
        const minimum = [major, minor, patch].join(".");
        if (isStableVersion(minimum))
            engines[name] = ">=" + minimum;
    }
    return engines;
}
/** Resolve the selected version and its engines together in one bounded GET. */
async function fetchRegistryRelease(fetchImpl, { target, timeoutMs = exports.REGISTRY_TIMEOUT_MS } = {}) {
    const controller = new AbortController();
    const deadline = Promise.withResolvers();
    const timer = setTimeout(() => {
        deadline.reject(new Error("timeout"));
        controller.abort();
    }, timeoutMs);
    try {
        const response = await Promise.race([
            fetchImpl(exports.REGISTRY_URL, {
                signal: controller.signal,
                redirect: "error",
                headers: { Accept: "application/vnd.npm.install-v1+json" },
            }),
            deadline.promise,
        ]);
        if (!response.ok) {
            void response.body?.cancel().catch(() => { });
            return { ok: false, reason: "network_error" };
        }
        let body;
        try {
            body = await Promise.race([response.json(), deadline.promise]);
        }
        catch {
            return { ok: false, reason: controller.signal.aborted ? "timeout" : "unexpected-response" };
        }
        const pack = body;
        if (pack?.name !== undefined && pack.name !== exports.UPDATE_PACKAGE_SPEC) {
            return { ok: false, reason: "unexpected-response" };
        }
        const version = target ?? pack?.["dist-tags"]?.latest;
        if (!isStableVersion(version))
            return { ok: false, reason: "unexpected-response" };
        const record = pack?.versions?.[version];
        const matches = record?.version === version &&
            (record.name === undefined || record.name === exports.UPDATE_PACKAGE_SPEC);
        return { ok: true, version, engines: readEngines(matches ? record.engines : undefined) };
    }
    catch (err) {
        return { ok: false, reason: classifyRegistryError(err) };
    }
    finally {
        clearTimeout(timer);
    }
}
/** Best-effort shared cache. Readers see a complete record or a cache miss. */
async function cachedRegistryLatest(opts) {
    const file = path.join(opts.cacheDir, exports.REGISTRY_VERSION_CACHE_FILE);
    try {
        const cached = JSON.parse(fs.readFileSync(file, "utf8"));
        const age = opts.nowMs - Date.parse(cached?.fetchedAt);
        if (age >= 0 && age < exports.REGISTRY_VERSION_CACHE_TTL_MS && cached?.schema === 2 && isStableVersion(cached.latest)) {
            return { ok: true, version: cached.latest, engines: readEngines(cached.engines) };
        }
    }
    catch {
        // A missing, unreadable or malformed cache is a miss.
    }
    const result = await fetchRegistryRelease(opts.fetchImpl, { timeoutMs: opts.timeoutMs });
    if (!result.ok)
        return result;
    const temp = `${file}.${(0, node_crypto_1.randomUUID)()}.tmp`;
    try {
        fs.mkdirSync(opts.cacheDir, { recursive: true, mode: 0o700 });
        const record = { schema: 2, latest: result.version, engines: result.engines, fetchedAt: new Date(opts.nowMs).toISOString() };
        fs.writeFileSync(temp, JSON.stringify(record), { flag: "wx", mode: 0o600 });
        fs.renameSync(temp, file);
    }
    catch {
        try {
            fs.rmSync(temp, { force: true });
        }
        catch { /* Cache writes are optional. */ }
    }
    return result;
}

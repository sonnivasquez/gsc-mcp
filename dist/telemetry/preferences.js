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
exports.NOTICE = void 0;
exports.telemetryBlocked = telemetryBlocked;
exports.localReceipt = localReceipt;
exports.telemetryStatus = telemetryStatus;
exports.requestConsent = requestConsent;
exports.sessionIdentity = sessionIdentity;
exports.reserveCounts = reserveCounts;
exports.withConsent = withConsent;
exports.accessKeys = accessKeys;
exports.disableTelemetry = disableTelemetry;
exports.resetTelemetry = resetTelemetry;
exports.deleteTelemetry = deleteTelemetry;
// Local state only. Neither profiles nor environment variables can grant consent.
const node_crypto_1 = require("node:crypto");
const fs = __importStar(require("node:fs"));
const node_path_1 = require("node:path");
const promises_1 = require("node:timers/promises");
const zod_1 = require("zod");
const profiles_js_1 = require("../profiles.js");
const contract_js_1 = require("./contract.js");
const markers_js_1 = require("./markers.js");
const rights_js_1 = require("./rights.js");
const invitation_js_1 = require("./invitation.js");
const FILE = invitation_js_1.privateBuild ? ".gsc-telemetry.json.trial" : ".gsc-telemetry.json";
const RETENTION = contract_js_1.RETENTION_DAYS * 86_400_000;
exports.NOTICE = invitation_js_1.privateBuild ? 5 : contract_js_1.PUBLIC_NOTICE;
const hex = zod_1.z.string().length(64).regex(/^[a-f0-9]+$/);
const time = zod_1.z.number().int().nonnegative();
const choice = {
    notice: zod_1.z.union([zod_1.z.literal(1), zod_1.z.literal(2), zod_1.z.literal(3), zod_1.z.literal(4), zod_1.z.literal(5), zod_1.z.literal(contract_js_1.PUBLIC_NOTICE)]),
    locale: zod_1.z.enum(["en", "es"]),
    acceptedAt: time,
};
const schema = zod_1.z.strictObject({
    schema: zod_1.z.literal(1),
    revision: zod_1.z.number().int().positive(),
    previouslyEnabled: zod_1.z.literal(true).optional(),
    // Keep only the last local choice. Never copy identifiers, keys or counters.
    lastReceipt: zod_1.z.strictObject({ ...choice, notice: zod_1.z.union([zod_1.z.literal(5), zod_1.z.literal(contract_js_1.PUBLIC_NOTICE)]), endedAt: time }).optional(),
    active: zod_1.z.strictObject({
        ...choice,
        secret: hex,
        installation_id: hex,
        trialScope: hex.optional(),
        lastAttempt: time.optional(),
        confirmedDay: zod_1.z.iso.date().optional(),
        markers: markers_js_1.markers.optional(),
    }).nullable(),
    retired: zod_1.z.array(zod_1.z.strictObject({
        secret: hex, expiresAt: time, pending: zod_1.z.boolean(), idVersion: zod_1.z.literal(2).optional(),
    })),
});
function admitted(active, client) {
    if (!invitation_js_1.privateBuild)
        return active.trialScope === undefined;
    return !!active.trialScope && (0, invitation_js_1.invitation)(client)?.scope === active.trialScope;
}
function digest(domain, secret) {
    return (0, node_crypto_1.createHash)("sha256").update(domain, "utf8")
        .update(Buffer.from(secret, "hex")).digest("hex");
}
function deriveId(secret, notice = exports.NOTICE) {
    return notice < 4 ? digest(rights_js_1.domains.legacy, secret) :
        digest(rights_js_1.domains.installation, digest(rights_js_1.domains.access, secret));
}
function telemetryBlocked(env = process.env) {
    return env.GSC_TELEMETRY === "0" || env.GSC_TELEMETRY_DISABLED === "1" || env.DO_NOT_TRACK === "1" ||
        env.OTEL_SDK_DISABLED?.toLowerCase() === "true" ||
        (!!env.CI && !/^(0|false)$/i.test(env.CI));
}
function missing(err) {
    return err?.code === "ENOENT";
}
function checkDir(dir) {
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || (process.platform !== "win32" &&
        (stat.uid !== process.getuid?.() || (stat.mode & 0o022))))
        throw Error("Unsafe data directory");
}
function read(file) {
    let stat;
    try {
        stat = fs.lstatSync(file);
    }
    catch (err) {
        if (missing(err))
            return undefined;
        throw err;
    }
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024 ||
        (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077))))
        throw Error("Unsafe preference file");
    const parsed = schema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
    if (!parsed.success)
        throw Error("Invalid preferences");
    const { active, lastReceipt } = parsed.data;
    if (lastReceipt && (active || lastReceipt.endedAt > Date.now() ||
        lastReceipt.acceptedAt > lastReceipt.endedAt))
        throw Error("Invalid local receipt");
    if (active && (deriveId(active.secret, active.notice) !== active.installation_id ||
        active.acceptedAt > Date.now() || (active.lastAttempt ?? 0) > Date.now() ||
        (active.lastAttempt !== undefined && active.lastAttempt < active.acceptedAt)))
        throw Error("Invalid identity");
    if (parsed.data.retired.some(item => item.expiresAt > Date.now() + RETENTION ||
        item.secret === active?.secret))
        throw Error("Invalid deletion key");
    return parsed.data;
}
function idleDeadline(active) {
    return !invitation_js_1.privateBuild && active.notice === contract_js_1.PUBLIC_NOTICE
        ? (0, contract_js_1.consentDeadline)(active.lastAttempt ?? active.acceptedAt)
        : Infinity;
}
function ended(active) {
    return active.notice !== exports.NOTICE || (!!invitation_js_1.trial && Date.now() >= invitation_js_1.trial.until) || Date.now() >= idleDeadline(active);
}
function needsCleanup(state) {
    return (!!state.active && ended(state.active)) ||
        (!!state.lastReceipt && state.lastReceipt.endedAt + RETENTION <= Date.now()) ||
        state.retired.some(item => item.expiresAt <= Date.now());
}
// Lock only for the local read/modify/rename. Never wait for input or a
// network response while holding it. A stuck lock denies access.
async function transaction(fn, reset = false, signal) {
    const dir = (0, profiles_js_1.dataDir)();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    checkDir(dir);
    const file = (0, node_path_1.join)(dir, FILE);
    const lock = file + ".lock";
    const temp = (0, node_path_1.join)(lock, "next");
    for (let tries = 0;; tries++) {
        signal?.throwIfAborted();
        try {
            fs.mkdirSync(lock, { mode: 0o700 });
            break;
        }
        catch (err) {
            if (err.code !== "EEXIST" || tries >= 50)
                throw err;
            await (0, promises_1.setTimeout)(10, undefined, { signal, ref: !signal });
        }
    }
    try {
        let state;
        try {
            state = read(file);
        }
        catch (error) {
            if (!reset)
                throw error;
        }
        const save = (next) => {
            const json = JSON.stringify(next);
            if (json.length > 1024 * 1024)
                throw Error("Preferences full");
            fs.writeFileSync(temp, json, { flag: "wx", mode: 0o600 });
            fs.renameSync(temp, file);
        };
        if (state && !reset && needsCleanup(state)) {
            // Persist withdrawal under the lock so an older CLI cannot reuse a
            // superseded choice. Keep deletion capability for previous attempts.
            if (state.active && ended(state.active)) {
                const old = state.active;
                state = off(state, Math.min(Date.now(), idleDeadline(old)));
                retire(state, old);
            }
            state.retired = state.retired.filter(item => item.expiresAt > Date.now());
            if (state.lastReceipt && state.lastReceipt.endedAt + RETENTION <= Date.now())
                delete state.lastReceipt;
            save(state);
        }
        return fn(state, save);
    }
    finally {
        try {
            fs.unlinkSync(temp);
        }
        catch { /* already published */ }
        fs.rmdirSync(lock);
    }
}
function off(state, endedAt = Date.now()) {
    // Earlier notices did not disclose post-withdrawal receipt retention.
    const lastReceipt = state?.active && (state.active.notice === 5 || state.active.notice === contract_js_1.PUBLIC_NOTICE) ? {
        notice: state.active.notice, locale: state.active.locale, acceptedAt: state.active.acceptedAt, endedAt,
    } : state?.lastReceipt;
    return { schema: 1, revision: (state?.revision ?? 0) + 1, active: null, retired: state?.retired ?? [],
        ...(lastReceipt ? { lastReceipt } : {}),
        ...(state?.active || state?.previouslyEnabled ? { previouslyEnabled: true } : {}) };
}
function snapshot() {
    const dir = (0, profiles_js_1.dataDir)();
    try {
        checkDir(dir);
    }
    catch (err) {
        if (missing(err))
            return undefined;
        throw err;
    }
    if (fs.existsSync((0, node_path_1.join)(dir, FILE + ".lock")))
        throw Error("Busy");
    return read((0, node_path_1.join)(dir, FILE));
}
async function currentState() {
    const state = snapshot();
    return state && needsCleanup(state) ? transaction(current => current) : state;
}
function receiptFor({ notice, locale, acceptedAt }) {
    return { notice, locale, acceptedAt: new Date(acceptedAt).toISOString() };
}
// An export of the user's own record, not a server attestation or proof of erasure.
async function localReceipt() {
    const state = await currentState();
    const value = state?.active ?? state?.lastReceipt;
    if (!value)
        return null;
    return {
        scope: invitation_js_1.privateBuild ? "trial-directory-usage" : "directory-usage",
        ...receiptFor(value),
        endedAt: state?.lastReceipt ? new Date(state.lastReceipt.endedAt).toISOString() : null,
    };
}
async function telemetryStatus() {
    const state = await currentState();
    const active = state?.active;
    const pending = state?.retired.some(item => item.pending && item.expiresAt > Date.now()) ?? false;
    const receipt = active ? receiptFor(active) : undefined;
    return { consent: !!active, blocked: telemetryBlocked(), pending, ...(receipt ? { receipt } : {}) };
}
// Reserve one prompt per directory without storing an identifier. Even a
// closed terminal leaves a negative preference. A subsequent disable wins
// over a stale prompt, including when the prompt was opened by another CLI.
async function requestConsent(explicit, locale, ask) {
    if (telemetryBlocked())
        return false;
    const scope = (0, invitation_js_1.invitation)()?.scope;
    if (invitation_js_1.privateBuild && !scope)
        return false;
    const ticket = await transaction((state, save) => {
        if (state?.active || (state && !explicit))
            return undefined;
        const reserved = off(state);
        save(reserved);
        return reserved.revision;
    });
    if (ticket === undefined || telemetryBlocked() || await ask() !== true)
        return false;
    return transaction((state, save) => {
        if (!state || state.revision !== ticket || state.active || telemetryBlocked())
            return false;
        if (invitation_js_1.privateBuild && (0, invitation_js_1.invitation)()?.scope !== scope)
            return false;
        const secret = (0, node_crypto_1.randomBytes)(32).toString("hex");
        delete state.lastReceipt;
        state.active = { notice: exports.NOTICE, locale, acceptedAt: Date.now(), secret, installation_id: deriveId(secret) };
        if (scope)
            state.active.trialScope = scope;
        state.revision++;
        save(state);
        return true;
    });
}
// Capture only after MCP initialization. A caller must use the same identity
// at dispatch, never adopt a new consent on behalf of an older session.
function sessionIdentity(client) {
    if (telemetryBlocked())
        return undefined;
    try {
        const state = snapshot();
        if (state && needsCleanup(state)) {
            void transaction(() => { }).catch(() => { });
        }
        return state?.active && !ended(state.active) && admitted(state.active, client) ? state.active.installation_id : undefined;
    }
    catch {
        return undefined;
    }
}
async function reserveCounts(id, event, signal) {
    if (telemetryBlocked())
        return [];
    return transaction((state, save) => {
        if (!state?.active || state.active.installation_id !== id || telemetryBlocked() || !admitted(state.active, event.client))
            return [];
        const previous = state.active.markers;
        const change = (0, markers_js_1.advance)(previous, state.previouslyEnabled ? { ...event, origin: "reactivated" } : event);
        if (!change)
            return [];
        if (change.counts.length || change.next.lastVersion !== previous?.lastVersion ||
            change.next.cohort !== previous?.cohort) {
            state.active.markers = markers_js_1.markers.parse(change.next);
            save(state);
        }
        return change.counts;
    }, false, signal);
}
// Start under the same lock as withdrawal, then release it before waiting
// for I/O. An old session cannot start work under a new identity.
async function withConsent(id, start, closed) {
    if (telemetryBlocked() || sessionIdentity() !== id)
        return false;
    const controller = new AbortController();
    let timer;
    try {
        const transfer = await transaction((state, save) => {
            if (!state?.active || state.active.installation_id !== id || telemetryBlocked() || !admitted(state.active))
                return;
            state.active.lastAttempt = Date.now();
            save(state);
            const { acceptedAt, locale, confirmedDay } = state.active;
            const today = new Date(state.active.lastAttempt).toISOString().slice(0, 10);
            // After the original declaration window only an existing live grant
            // can authorize counts. Do not restore a withdrawn grant from a backup.
            const recent = state.active.lastAttempt < (0, contract_js_1.consentDeadline)(acceptedAt);
            const declare = !invitation_js_1.privateBuild && recent && (!confirmedDay || confirmedDay > today ||
                state.active.lastAttempt >= (0, contract_js_1.consentDeadline)(Date.parse(confirmedDay)));
            return { finished: start(controller.signal, declare ? {
                    notice: contract_js_1.PUBLIC_NOTICE, language: locale, action: "opt_in",
                    accepted_day: new Date(acceptedAt).toISOString().slice(0, 10),
                } : undefined), declare, today, recent };
        }, false, closed);
        if (!transfer)
            return false;
        timer = setInterval(() => {
            if (sessionIdentity() !== id)
                controller.abort();
        }, 50);
        timer.unref();
        const ok = await transfer.finished;
        clearInterval(timer);
        if ((ok === true && transfer.declare) || ok === "unconfirmed") {
            await transaction((state, save) => {
                if (state?.active?.installation_id !== id)
                    return;
                if (ok === "unconfirmed" && !invitation_js_1.privateBuild && !transfer.recent) {
                    const next = off(state);
                    retire(next, state.active);
                    save(next);
                    return;
                }
                if (ok === "unconfirmed")
                    delete state.active.confirmedDay;
                else
                    state.active.confirmedDay = transfer.today;
                save(state);
            });
        }
        return ok === true && sessionIdentity() === id;
    }
    catch {
        controller.abort();
        return false;
    }
    finally {
        clearInterval(timer);
    }
}
function retire(state, active) {
    // An identity never used for a transmission has no remote records.
    if (active.lastAttempt === undefined)
        return;
    const expiresAt = active.lastAttempt + RETENTION;
    if (expiresAt > Date.now())
        state.retired.push({
            secret: active.secret, expiresAt, pending: false, ...(active.notice >= 4 ? { idVersion: 2 } : {}),
        });
}
// Explicit terminal access can outlive withdrawal. Never return the deletion
// key. Pre-release v1 IDs retain deletion only, with no fallback to raw IDs.
function accessKeys() {
    if (telemetryBlocked())
        throw Error("Blocked");
    const state = snapshot();
    const now = Date.now();
    const keys = [];
    let legacy = false;
    if (state?.active?.lastAttempt !== undefined && state.active.lastAttempt + RETENTION > now) {
        if (state.active.notice >= 4)
            keys.push(digest(rights_js_1.domains.access, state.active.secret));
        else
            legacy = true;
    }
    for (const item of state?.retired ?? []) {
        if (item.expiresAt <= now)
            continue;
        if (item.idVersion === 2)
            keys.push(digest(rights_js_1.domains.access, item.secret));
        else
            legacy = true;
    }
    return { keys, legacy };
}
async function disableTelemetry() {
    await transaction((state, save) => {
        const next = off(state);
        if (state?.active)
            retire(next, state.active);
        save(next);
    });
}
// Only after the CLI's explicit destructive-action warning.
async function resetTelemetry() {
    await transaction((state, save) => save({
        schema: 1, revision: (state?.revision ?? 0) + 1, active: null, retired: [],
    }), true);
}
async function deleteTelemetry(erase) {
    const secrets = await transaction((state, save) => {
        const next = off(state);
        if (state?.active)
            retire(next, state.active);
        for (const item of next.retired)
            item.pending = true;
        save(next);
        return next.retired.map(({ secret, idVersion }) => ({
            deletion_secret: secret, ...(idVersion ? { id_version: idVersion } : {}),
        }));
    });
    if (!secrets.length)
        return "none";
    if (!erase || telemetryBlocked())
        return "pending";
    let pending = false;
    let unavailable = false;
    for (const proof of secrets) {
        try {
            // Another CLI may have reset the directory or confirmed a later key
            // while this invocation was waiting for a previous request.
            const retained = snapshot()?.retired.find(item => item.secret === proof.deletion_secret);
            if (!retained?.pending || retained.expiresAt <= Date.now()) {
                unavailable = true;
                continue;
            }
            if (telemetryBlocked() || await erase(proof) !== true) {
                pending = true;
                continue;
            }
            await transaction((state, save) => {
                if (!state)
                    return;
                state.retired = state.retired.filter(item => item.secret !== proof.deletion_secret);
                save(state);
            });
        }
        catch {
            pending = true;
        }
    }
    return unavailable ? "unconfirmed" : pending ? "pending" : "deleted";
}

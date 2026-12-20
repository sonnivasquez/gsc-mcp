"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startSession = startSession;
const version_js_1 = require("../version.js");
const contract_js_1 = require("./contract.js");
const markers_js_1 = require("./markers.js");
const preferences_js_1 = require("./preferences.js");
const endpoint = "https://telemetry.gscmcp.dev/v1/counts";
const versions = new Set([version_js_1.CLI_VERSION]);
async function transmit(receiver, id, counts, closed) {
    await (0, preferences_js_1.withConsent)(id, async (revoked) => {
        if (closed.aborted)
            return false;
        const body = JSON.stringify({ schema: 1, installation_id: id, counts });
        if (!(0, contract_js_1.parseCountsV1)(body, Date.now(), versions))
            return false;
        const signal = AbortSignal.any([closed, revoked, AbortSignal.timeout(1000)]);
        const response = await receiver(endpoint, {
            method: "POST", headers: { "Content-Type": "application/json" }, body,
            credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
        });
        void response.body?.cancel().catch(() => { });
        return response.ok;
    }, closed);
}
// Receiver injection is internal, for isolated tests. The shipped entrypoint
// supplies none until the pilot is approved. No env, CLI or MCP override.
function startSession(receiver, clientName) {
    const id = (0, preferences_js_1.sessionIdentity)();
    if (!id)
        return;
    const client = (0, markers_js_1.normalizeClient)(clientName);
    const closed = new AbortController();
    let counters;
    let connected = true;
    let success = false;
    let running = false;
    let scheduled;
    function close() {
        if (closed.signal.aborted)
            return;
        closed.abort();
        clearImmediate(scheduled);
        success = connected = false;
        void counters?.shutdown().catch(() => { });
        counters = undefined;
    }
    async function drain(identity) {
        scheduled = undefined;
        running = true;
        try {
            if (closed.signal.aborted || (0, preferences_js_1.sessionIdentity)() !== identity)
                return close();
            const event = { connected, success, client, version: version_js_1.CLI_VERSION, origin: "unknown", now: Date.now() };
            connected = success = false;
            const reserved = await (0, preferences_js_1.reserveCounts)(identity, event, closed.signal);
            if (!reserved.length || closed.signal.aborted)
                return;
            if (!counters) {
                const { createCounters } = await import("./metrics.js");
                if (closed.signal.aborted || (0, preferences_js_1.sessionIdentity)() !== identity)
                    return close();
                counters = createCounters();
            }
            const counts = await counters.collect(reserved);
            if (counts.length && !closed.signal.aborted)
                await transmit(receiver, identity, counts, closed.signal);
        }
        catch {
            // Storage, SDK and network failures must never reach MCP or be retried.
            close();
        }
        finally {
            running = false;
            if (success)
                schedule();
        }
    }
    function schedule() {
        if (!running && !scheduled && !closed.signal.aborted) {
            scheduled = setImmediate(() => { void drain(id); });
            scheduled.unref();
        }
    }
    schedule();
    return {
        success() {
            if (closed.signal.aborted)
                return;
            success = true;
            schedule();
        },
        close,
    };
}

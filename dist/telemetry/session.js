"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startSession = startSession;
const policy_js_1 = require("./policy.js");
const version_js_1 = require("../version.js");
const contract_js_1 = require("./contract.js");
const markers_js_1 = require("./markers.js");
const preferences_js_1 = require("./preferences.js");
const invitation_js_1 = require("./invitation.js");
const versions = new Set([version_js_1.CLI_VERSION]);
async function transmit(receiver, id, client, counts, closed) {
    await (0, preferences_js_1.withConsent)(id, async (revoked, consent) => {
        if (closed.aborted)
            return false;
        const body = JSON.stringify({ schema: invitation_js_1.privateBuild ? 1 : 2, installation_id: id, consent, counts });
        if (!(invitation_js_1.privateBuild ? contract_js_1.parseCountsV1 : contract_js_1.parseCountsV2)(body, Date.now(), versions))
            return false;
        const headers = { "Content-Type": "application/json" };
        if (invitation_js_1.privateBuild) {
            const pass = (0, invitation_js_1.invitation)(client);
            if (!pass || !invitation_js_1.trial || Date.now() >= invitation_js_1.trial.until)
                return false;
            headers["X-GSC-Invitation"] = pass.key;
        }
        const signal = AbortSignal.any([closed, revoked, AbortSignal.timeout(1000)]);
        const response = await receiver(policy_js_1.countsURL, {
            method: "POST", headers, body,
            credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
        });
        void response.body?.cancel().catch(() => { });
        // A restored database may lack the declaration. Wait for the next
        // ordinary batch instead of retrying, prompting or sending a new request.
        if (!invitation_js_1.privateBuild && response.status === 409)
            return "unconfirmed";
        return response.status === 204;
    }, closed);
}
// Only a session initialized after local consent can submit counts.
function startSession(receiver, clientName) {
    const client = (0, markers_js_1.normalizeClient)(clientName);
    const id = (0, preferences_js_1.sessionIdentity)(client);
    if (!id)
        return;
    const closed = new AbortController();
    let counters;
    let connected = true;
    let success = false;
    let running = false;
    let scheduled;
    const deadline = invitation_js_1.trial && setTimeout(close, Math.max(0, invitation_js_1.trial.until - Date.now())).unref();
    function close() {
        if (closed.signal.aborted)
            return;
        closed.abort();
        clearTimeout(deadline);
        clearImmediate(scheduled);
        success = connected = false;
        void counters?.shutdown().catch(() => { });
        counters = undefined;
    }
    async function drain(identity) {
        scheduled = undefined;
        running = true;
        try {
            if (closed.signal.aborted || (0, preferences_js_1.sessionIdentity)(client) !== identity)
                return close();
            const event = { connected, success, client, version: version_js_1.CLI_VERSION, origin: "unknown", now: Date.now() };
            connected = success = false;
            const reserved = await (0, preferences_js_1.reserveCounts)(identity, event, closed.signal);
            if (!reserved.length || closed.signal.aborted)
                return;
            if (!counters) {
                const { createCounters } = await import("./metrics.js");
                if (closed.signal.aborted || (0, preferences_js_1.sessionIdentity)(client) !== identity)
                    return close();
                counters = createCounters();
            }
            const counts = await counters.collect(reserved);
            if (counts.length && !closed.signal.aborted)
                await transmit(receiver, identity, client, counts, closed.signal);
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

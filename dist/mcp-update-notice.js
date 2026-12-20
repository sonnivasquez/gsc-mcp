"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.observeSeo = observeSeo;
exports.seoOutcome = seoOutcome;
exports.registerClosedTool = registerClosedTool;
exports.createReadToolRegistrar = createReadToolRegistrar;
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const zod_1 = require("zod");
const registry_version_js_1 = require("./registry-version.js");
const update_compatibility_js_1 = require("./update-compatibility.js");
const update_notice_js_1 = require("./update-notice.js");
// Handler control signal, never part of the MCP payload. The observer
// receives no tool name, arguments, result, request ID or exception.
const completed = new WeakSet();
const observers = new WeakMap();
function observeSeo(server, success) {
    observers.set(server, success);
}
function seoOutcome(result, success) {
    if (success)
        completed.add(result);
    return result;
}
// Enforce the closed schemas advertised through tools/list. Dropping an
// unknown key silently can broaden a request or discard a filter.
function registerClosedTool(server, name, description, shape, callback) {
    const inputSchema = Object.keys(shape).length ? zod_1.z.strictObject(shape) : zod_1.z.object(shape);
    server.registerTool(name, { description, inputSchema }, async (input, extra) => {
        const result = await callback(input, extra);
        if (!extra.signal.aborted && !result.isError && completed.has(result)) {
            try {
                observers.get(server)?.();
            }
            catch { /* Optional measurement only. */ }
        }
        return result;
    });
}
const RETRY_DELAY_MS = 60_000;
function text(text) {
    return { type: "text", text };
}
/** Only read tools opt into a prompt that can defer execution. */
function createReadToolRegistrar(server, lookup = () => (0, update_notice_js_1.findAvailableUpdate)("mcp")) {
    let nextCheckAt = 0;
    let lastNoticedVersion;
    function reserveVersion(version, local = false, blocked = false) {
        const reservation = (0, update_notice_js_1.reserveUpdateNotice)(blocked ? `blocked-${version}` : local ? `local-${version}` : version);
        // Another session can remove its delivery marker if its response is cancelled.
        if (reservation === "delivered")
            return undefined;
        if (reservation === "busy") {
            nextCheckAt = Date.now() + RETRY_DELAY_MS;
            return undefined;
        }
        return reservation;
    }
    return (name, description, schema, callback) => {
        const wrapped = async (input, extra) => {
            let version;
            let local = false;
            let blocked;
            if (Date.now() >= nextCheckAt && process.env.GSC_UPDATE_CHECK !== "0") {
                // Parallel calls proceed while the first call checks or asks. Retry
                // transient failures on a later call, never in a background timer.
                nextCheckAt = Date.now() + RETRY_DELAY_MS;
                const update = await lookup();
                if (update && !extra.signal.aborted) {
                    nextCheckAt = Date.now() + registry_version_js_1.REGISTRY_VERSION_CACHE_TTL_MS;
                    blocked = (0, update_compatibility_js_1.updateBlock)(update);
                    local = update.installation === "not-global";
                    if (lastNoticedVersion !== update.version)
                        version = update.version;
                }
            }
            extra.signal.throwIfAborted();
            if (!version)
                return callback(input, extra);
            const guidance = blocked ?? (local
                ? "Update the npx version, local package or plugin in your MCP client, then reconnect and check gsc_capabilities."
                : `Run gsc update --to ${version} with the CLI that runs this server, then reconnect GSC MCP.`);
            const elicitation = server.server.getClientCapabilities()?.elicitation;
            if (!blocked && !local && elicitation && (elicitation.form !== undefined || Object.keys(elicitation).length === 0)) {
                const reservation = reserveVersion(version);
                if (!reservation)
                    return callback(input, extra);
                const answer = await extra.sendRequest({
                    method: "elicitation/create",
                    params: {
                        mode: "form",
                        message: `GSC MCP ${version} is available. Choose whether to update before running this request.`,
                        requestedSchema: {
                            type: "object",
                            properties: {
                                action: { type: "string", enum: ["update", "continue"], enumNames: ["Update now", "Continue"] },
                            },
                            required: ["action"],
                        },
                    },
                }, types_js_1.ElicitResultSchema, { timeout: 20_000, signal: extra.signal }).catch(() => {
                    // Release the reservation before falling back to a text notice.
                    reservation.release();
                    return undefined;
                });
                if (answer) {
                    reservation.complete();
                    lastNoticedVersion = version;
                    if (answer.action === "accept" && answer.content?.action === "update") {
                        return { isError: true, content: [text(`Request paused for update. ${guidance} Retry the request after reconnecting.`)] };
                    }
                    extra.signal.throwIfAborted();
                    return callback(input, extra);
                }
            }
            try {
                extra.signal.throwIfAborted();
                const result = await callback(input, extra);
                extra.signal.throwIfAborted();
                const notice = text(`GSC MCP ${version} is available. ${guidance}`);
                const response = { ...result, content: [...result.content, notice] };
                const undoDelivery = reserveVersion(version, local, !!blocked)?.complete();
                if (!undoDelivery)
                    return result;
                lastNoticedVersion = version;
                // The SDK can still discard the response if the request is cancelled.
                extra.signal.addEventListener("abort", () => {
                    undoDelivery();
                    if (lastNoticedVersion === version) {
                        lastNoticedVersion = undefined;
                        nextCheckAt = 0;
                    }
                }, { once: true });
                return seoOutcome(response, completed.has(result));
            }
            catch (error) {
                nextCheckAt = 0;
                throw error;
            }
        };
        registerClosedTool(server, name, description, schema, wrapped);
    };
}

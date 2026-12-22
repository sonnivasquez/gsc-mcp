"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.telemetryReceiver = exports.deletionURL = exports.countsURL = void 0;
// No env, MCP input or exporter configuration can change the recipient.
const origin = "https://telemetry.gscmcp.dev";
exports.countsURL = origin + "/v1/counts";
exports.deletionURL = origin + "/v1/delete";
const telemetryReceiver = (url, options) => {
    if (url !== exports.countsURL && url !== exports.deletionURL)
        throw Error("Unexpected telemetry destination");
    return fetch(url, { ...options, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
};
exports.telemetryReceiver = telemetryReceiver;

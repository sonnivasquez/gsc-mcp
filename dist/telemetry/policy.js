"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.telemetryReceiver = exports.deletionURL = exports.accessURL = exports.countsURL = void 0;
const invitation_js_1 = require("./invitation.js");
// No env, MCP input or exporter configuration can change the recipient.
const origin = invitation_js_1.privateBuild ? "https://trial.gscmcp.dev" : "https://telemetry.gscmcp.dev";
exports.countsURL = origin + "/v1/counts";
exports.accessURL = origin + "/v1/access";
exports.deletionURL = origin + "/v1/delete";
const telemetryReceiver = (url, options) => {
    if (url !== exports.countsURL && url !== exports.deletionURL && url !== exports.accessURL)
        throw Error("Unexpected telemetry destination");
    return fetch(url, { ...options, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
};
exports.telemetryReceiver = telemetryReceiver;

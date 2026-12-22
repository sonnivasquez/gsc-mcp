import type { Receiver } from "./session.js";

// No env, MCP input or exporter configuration can change the recipient.
const origin = "https://telemetry.gscmcp.dev";
export const countsURL = origin + "/v1/counts";
export const deletionURL = origin + "/v1/delete";

export const telemetryReceiver: Receiver = (url, options) => {
  if (url !== countsURL && url !== deletionURL) throw Error("Unexpected telemetry destination");
  return fetch(url, { ...options, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
};

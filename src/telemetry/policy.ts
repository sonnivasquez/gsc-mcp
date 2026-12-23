import type { Receiver } from "./session.js";
import { privateBuild } from "./invitation.js";

// No env, MCP input or exporter configuration can change the recipient.
const origin = privateBuild ? "https://trial.gscmcp.dev" : "https://telemetry.gscmcp.dev";
export const countsURL = origin + "/v1/counts";
export const accessURL = origin + "/v1/access";
export const deletionURL = origin + "/v1/delete";

export const telemetryReceiver: Receiver = (url, options) => {
  if (url !== countsURL && url !== deletionURL && url !== accessURL) throw Error("Unexpected telemetry destination");
  return fetch(url, { ...options, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
};

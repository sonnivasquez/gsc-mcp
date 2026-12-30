import { z } from "zod";
import { client, isoWeek, version, type CountsV1 } from "./contract.js";

type Client = z.infer<typeof client>;
type Counts = CountsV1["counts"];
const day = z.iso.date();
export const markers = z.strictObject({
  connected: day,
  active: day.optional(),
  cohort: day.optional(),
  week: z.string().regex(/^\d{4}-W\d{2}$/),
  clients: z.array(client).max(client.options.length),
  versions: z.array(version).max(128),
  updates: z.array(version).max(128),
  lastVersion: version.optional(),
});
export type Markers = z.infer<typeof markers>;
export interface Observation {
  connected: boolean;
  success: boolean;
  client: Client;
  version: string;
  // Only trusted local evidence may classify an installation as new.
  origin: "unknown" | "new" | "existing" | "reactivated";
  now: number;
}

export function normalizeClient(name?: string): Client {
  switch (name?.trim().toLowerCase()) {
    case "claude desktop": case "claude-desktop": return "claude_desktop";
    case "claude code": case "claude-code": return "claude_code";
    case "cursor": case "cursor-vscode": return "cursor";
    case "codex": case "codex-cli": case "codex-mcp-client": return "codex";
    case "visual studio code": case "vscode": case "vs code": return "vscode";
    case "opencode": return "opencode";
    default: return "other";
  }
}

// Called under the preference lock. The reserved periods are intentionally
// consumed even when the network later fails. No retry queue or sent bodies.
export function advance(previous: Markers | undefined, event: Observation) {
  const { now, connected, success, client, version, origin } = event;
  const today = new Date(now).toISOString().slice(0, 10);
  const week = isoWeek(now);
  const counts: Counts = [];
  if (!previous && !connected) return;
  const next: Markers = previous ? { ...previous } : {
    connected: today, week, clients: [], versions: [], updates: [],
  };
  if (today < next.connected || (next.active && today < next.active)) return;
  if (!previous) {
    counts.push({ metric: "first_seen", period: week, origin });
    if (origin === "new") next.cohort = today;
  }
  if (connected && previous?.connected !== today) {
    counts.push({ metric: "connected_day", period: today });
    next.connected = today;
  }
  if (next.week !== week) {
    next.week = week;
    next.clients = [];
    next.versions = [];
    next.updates = [];
  }
  if (next.cohort && Date.parse(today) - Date.parse(next.cohort) >= 7 * 86400000) delete next.cohort;
  if (success) {
    if (next.active !== today) counts.push({ metric: "active_day", period: today });
    if (!next.active || isoWeek(Date.parse(next.active)) !== week) counts.push({ metric: "active_week", period: week });
    if (next.active?.slice(0, 7) !== today.slice(0, 7)) counts.push({ metric: "active_month", period: today.slice(0, 7) });
    if (!next.clients.includes(client)) {
      next.clients = [...next.clients, client];
      counts.push({ metric: "active_client_week", period: week, client });
    }
    if (!next.versions.includes(version)) {
      next.versions = [...next.versions, version];
      counts.push({ metric: "active_version_week", period: week, version });
    }
    if (next.lastVersion && next.lastVersion !== version && !next.updates.includes(version)) {
      next.updates = [...next.updates, version];
      counts.push({ metric: "updated_week", period: week, version });
    }
    if (!next.active && next.cohort && next.cohort <= today) {
      counts.push({ metric: "activated_7d", period: isoWeek(Date.parse(next.cohort)) });
    }
    delete next.cohort;
    next.active = today;
    next.lastVersion = version;
  }
  return { next, counts };
}

// Shared wire contract only. No environment, storage, SDK or network access.
import { z } from "zod";

export const MAX_COUNTS_BYTES = 2048;
export const MAX_COUNTS = 8;
export const client = z.enum(["claude_desktop", "claude_code", "cursor", "codex", "vscode", "opencode", "other"]);
const origin = z.enum(["new", "existing", "reactivated", "unknown"]);
export const version = z.string().max(32).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const period = z.string().max(10);

const count = z.discriminatedUnion("metric", [
  z.strictObject({ metric: z.literal("first_seen"), period, origin }),
  z.strictObject({ metric: z.literal("connected_day"), period }),
  z.strictObject({ metric: z.literal("active_day"), period }),
  z.strictObject({ metric: z.literal("active_week"), period }),
  z.strictObject({ metric: z.literal("active_month"), period }),
  z.strictObject({ metric: z.literal("active_client_week"), period, client }),
  z.strictObject({ metric: z.literal("active_version_week"), period, version }),
  z.strictObject({ metric: z.literal("updated_week"), period, version }),
  z.strictObject({ metric: z.literal("activated_7d"), period }),
]);

const batch = z.strictObject({
  schema: z.literal(1),
  installation_id: z.string().length(64).regex(/^[0-9a-f]+$/),
  counts: z.array(count).min(1).max(MAX_COUNTS),
});

export type CountsV1 = z.infer<typeof batch>;
const DAY = 86_400_000;

export function isoWeek(ms: number): string {
  // The Thursday determines the ISO week year, including at New Year.
  const date = new Date(ms);
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  const week = 1 + Math.floor((date.getTime() - Date.UTC(year, 0, 1)) / (7 * DAY));
  return year + "-W" + String(week).padStart(2, "0");
}

function inPeriod(item: CountsV1["counts"][number], ms: number): boolean {
  const day = new Date(ms).toISOString().slice(0, 10);
  switch (item.metric) {
    case "connected_day":
    case "active_day":
      return item.period === day;
    case "active_month":
      return item.period === day.slice(0, 7);
    case "activated_7d":
      // The cohort is the week of enrolment, zero to six UTC days earlier.
      return item.period === isoWeek(ms) || item.period === isoWeek(ms - 6 * DAY);
    default:
      return item.period === isoWeek(ms);
  }
}

// Use the same JSON validator before transmission and after a bounded read.
// Never echo rejected input or parser diagnostics. The receiver must still
// deduplicate across batches and verify cohort eligibility separately.
export function parseCountsV1(json: string, now: number, publicVersions: ReadonlySet<string>): CountsV1 | null {
  if (json.length > MAX_COUNTS_BYTES || new TextEncoder().encode(json).length > MAX_COUNTS_BYTES ||
      !Number.isFinite(new Date(now).getTime())) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = batch.safeParse(value);
  if (!parsed.success) return null;
  const counts = parsed.data.counts;
  // Allow one second in transit at a UTC boundary, with one clock per batch.
  if (!counts.every(item => inPeriod(item, now)) && !counts.every(item => inPeriod(item, now - 1000))) return null;
  const seen = new Set<string>();
  for (const item of parsed.data.counts) {
    if ("version" in item && !publicVersions.has(item.version)) return null;
    const dimension = "client" in item ? item.client : "version" in item ? item.version : "";
    const key = [item.metric, dimension].join("/");
    if (seen.has(key)) return null;
    seen.add(key);
  }
  return parsed.data;
}

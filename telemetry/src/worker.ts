import { ownerSession, type PanelAccess } from "./access";
import { MAX_COUNTS_BYTES, parseCountsV1, parseCountsV2 } from "../../src/telemetry/contract";
import { accessId, date, deletionId, erase, ingest, linkedRecords } from "./storage";
import { purgeStores } from "./retention";
import { dashboard } from "./dashboard";
import { admit, type Admission } from "./admission";
import { openAt, parseTrial } from "../../src/telemetry/trial";
import { checkDelivery, deliver, requireRetraction, verifyLedger } from "./ledger";
import { auditQuery, auditWarnings } from "./health";

// ISO 3166-1 alpha-2, from the pinned Workers runtime definitions.
const countries = new Set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));
function country(req: Request) {
  try {
    const value = req.cf?.country;
    if (typeof value === "string" && countries.has(value)) return value;
  } catch { /* Classification is optional. */ }
  return "unknown";
}

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};
function empty(status: number) { return new Response(null, { status, headers }); }

// Only the authenticated pilot receives a bounded diagnostic. Never reflect
// exception text, SQL, identifiers, credentials or the request body.
type Reason = "paused" | "settings" | "burst" | "quota" | "limiter" | "storage" | "receiver";
function failure(status: number, pilot: PanelAccess | undefined, reason: Reason) {
  const res = empty(status);
  if (pilot) res.headers.set("X-GSC-Pilot-Reason", reason);
  return res;
}

async function read(req: Request) {
  if (Number(req.headers.get("content-length")) > MAX_COUNTS_BYTES) return;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const bytes = new Uint8Array(MAX_COUNTS_BYTES);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.byteLength > MAX_COUNTS_BYTES) {
      await reader.cancel();
      return;
    }
    bytes.set(value, length);
    length += value.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
}

// Each view has an independent random ID, even within the same session.
async function auditedDashboard(archive: D1Database, session: string, render: () => Promise<string>) {
  const view = crypto.randomUUID();
  const append = async (event: "authorized" | "failed" | "rendered") => {
    const result = await archive.prepare(
      "INSERT INTO panel_events(view_id, at_utc, actor, action, result, session_ref) VALUES(?,?,'owner','dashboard.read',?,?)"
    ).bind(view, new Date().toISOString(), event, session).run();
    if (!result.success || result.meta.changes !== 1) throw Error("Panel audit unavailable");
  };
  await append("authorized");
  let html: string;
  try { html = await render(); }
  catch (error) { await append("failed"); throw error; }
  await append("rendered");
  return html;
}

export type PilotEnv = Omit<Env, "PANEL_AUDIT" | "ERASURE_LEDGER">;
type Mode = { kind:"synthetic"; access:PanelAccess } | { kind:"volunteers" | "rehearsal"; access:VolunteerEnv };
async function handle(req: Request, env: Env | PilotEnv | VolunteerEnv, mode?: Mode) {
  const pilot = mode?.kind === "synthetic" ? mode.access : undefined;
  const volunteers = mode?.kind === "volunteers" || mode?.kind === "rehearsal";
  const synthetic = !!pilot || mode?.kind === "rehearsal";
  const url = new URL(req.url);
  if (url.protocol !== "https:" || req.url.includes("?") || url.hash) return empty(400);
  const path = url.pathname;
  if (!["/dashboard", "/v1/counts", "/v1/delete", "/v1/access"].includes(path)) return empty(404);
  if (req.method !== (path === "/dashboard" ? "GET" : "POST")) return empty(405);
  const limit = Number(env.DAILY_LIMIT);
  if (path === "/v1/counts") {
    if (env.INGEST !== "on") return failure(503, pilot, "paused");
    if (!Number.isSafeInteger(limit) || limit < 1) return failure(503, pilot, "settings");
  }
  try {
    if (!(await env.LIMITER.limit({ key: path })).success) return failure(429, pilot, "burst");
  } catch {
    return failure(503, pilot, "limiter");
  }
  const now = Date.now();
  if (path === "/dashboard") {
    const session = await ownerSession(req, env);
    if (!session) return empty(403);
    const trial = volunteers && parseTrial(mode.access.TRIAL_MANIFEST);
    const enabled = env.INGEST === "on" && (!volunteers || (trial && openAt(trial, now) && trial.seats.some(s => !s.revoked)));
    const render = () => dashboard(env.DB, now, enabled ? limit : 0, synthetic);
    // The general receiver requires an independent record before reading
    // analytics and before releasing the response. Synthetic profiles stay isolated.
    let html: string;
    if (mode) html = await render();
    else {
      try {
        if (!("PANEL_AUDIT" in env) || !env.PANEL_AUDIT || env.PANEL_AUDIT === env.DB) throw Error();
        html = await auditedDashboard(env.PANEL_AUDIT, session, render);
      } catch {
        // The archive itself may be down. Leave a sticky, non-identifying signal.
        await env.DB.prepare(`INSERT INTO audit_fault VALUES(1,?)
          ON CONFLICT(singleton) DO UPDATE SET last_failure=excluded.last_failure`)
          .bind(new Date(now).toISOString()).run();
        return empty(503);
      }
    }
    return new Response(html, {
      headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
    });
  }
  let seat: Admission | undefined;
  if (volunteers && path === "/v1/counts") {
    seat = await admit(req, mode.access.TRIAL_MANIFEST);
    if (!seat) return empty(403);
  } else if (req.headers.has("X-GSC-Invitation")) return empty(403);
  if (["cookie","authorization","content-encoding"].some(h => req.headers.has(h)) ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type") ?? "")) return empty(415);
  const json = await read(req).catch(() => "");
  if (json === undefined) return empty(413);
  if (path === "/v1/access") {
    const id = await accessId(json).catch(() => undefined);
    if (!id) return empty(400);
    const result = await linkedRecords(env, id, date(now), !mode);
    if (!result) return empty(413);
    return Response.json(result, { headers });
  }
  if (path === "/v1/delete") {
    const id = await deletionId(json).catch(() => undefined);
    if (!id) return empty(400);
    if (!mode) await requireRetraction(env.DB);
    const keys = await erase(env, id, date(now), volunteers);
    if (!mode) {
      if (!("ERASURE_LEDGER" in env)) return empty(503);
      await deliver(env, keys);
    }
  } else {
    if (seat && Date.now() >= seat.until) return empty(403);
    const batch = (mode ? parseCountsV1 : parseCountsV2)(json, now, new Set(env.VERSIONS.split(",")));
    if (!batch) return empty(400);
    if (seat && batch.counts.some(item => "client" in item && item.client !== seat.client)) return empty(403);
    const geo = batch.counts.some(i => i.metric === "first_seen");
    // Respect the one-second UTC rollover allowed by the shared validator.
    const signalDay = batch.counts.find(i => i.metric === "active_day" || i.metric === "connected_day")?.period;
    const used = await ingest(env, batch, geo && !synthetic ? country(req) : "unknown", signalDay ?? date(now), date(now), limit, seat);
    if (used === undefined) return failure(429, pilot, "quota");
  }
  return empty(204);
}

export function handleSynthetic(req: Request, env: PilotEnv) {
  return handle(req, env, { kind:"synthetic", access:env }).catch(error => {
    const message = error instanceof Error ? error.message : "";
    const reason = message.startsWith("D1_") ? "storage" :
      message === "Invalid key" || message === "Invalid key versions" ? "settings" : "receiver";
    return failure(503, env, reason);
  });
}

export function handleVolunteers(req: Request, env: VolunteerEnv) {
  return handleTrial(req, env, "volunteers");
}

export function handleTrial(req: Request, env: VolunteerEnv, kind: "volunteers" | "rehearsal") {
  return handle(req, env, { kind, access:env }).catch(error =>
    empty(error instanceof Error && error.message.includes("trial_denied") ? 403 : 503));
}

export default {
  async fetch(req, env) {
    try { return await handle(req, env); }
    catch (error) {
      // Only disclose a fixed status, never database diagnostics or a key.
      if (error instanceof Error && /consent_(required|conflict)/.test(error.message)) return empty(409);
      return empty(503);
    }
  },
  async scheduled(controller, env) {
    try {
      const day = date(Date.now());
      if (controller.cron === "*/15 * * * *") {
        await checkDelivery(env);
        const health = await env.PANEL_AUDIT.prepare(auditQuery).first();
        if (auditWarnings(health).length || await env.DB.prepare(
          "SELECT 1 FROM audit_fault LIMIT 1"
        ).first()) throw Error();
      } else {
        await purgeStores(env.DB, env.ERASURE_LEDGER, day);
        await verifyLedger(env);
      }
    } catch {
      throw Error("Telemetry maintenance failed");
    }
  },
} satisfies ExportedHandler<Env>;

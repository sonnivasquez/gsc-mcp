// Candidate for the public counts host. The deployed maintenance profile
// stays on closed.ts until a separate cutover. No dashboard or trial seats.
import receiver from "./worker";
import { operationalWarnings, statusQuery } from "./health";
import { checkDelivery, verifyLedger } from "./ledger";
import { date, purgeStores } from "./retention";
import { validateKeyring } from "./storage";

const origin = "https://telemetry.gscmcp.dev";
const counts = origin + "/v1/counts";
const paths = new Set([counts, origin + "/v1/access", origin + "/v1/delete"]);
const deny = (status: number) => new Response(null, {
  status, headers: { "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow" },
});

function separate(env: ProductionEnv) {
  const stores = [env.DB, env.ERASURE_LEDGER, env.PANEL_AUDIT];
  return stores.every(Boolean) && new Set(stores).size === stores.length;
}

function accepting(env: ProductionEnv) {
  return env.INGEST === "on" && env.VERSIONS === "1.4.0" &&
    /^(?:[1-9]\d{0,2}|1000)$/.test(env.DAILY_LIMIT);
}

async function heartbeat(env: ProductionEnv, column: "last_success" | "last_failure") {
  const result = await env.PANEL_AUDIT.prepare(
    `INSERT INTO retention_status(singleton,${column}) VALUES(1,?)
     ON CONFLICT(singleton) DO UPDATE SET ${column}=excluded.${column}`
  ).bind(new Date(Date.now()).toISOString()).run();
  if (!result.success || result.meta.changes !== 1) throw Error("Heartbeat unavailable");
}

export default {
  async fetch(req, env) {
    if (!paths.has(req.url)) return deny(404);
    if (req.method !== "POST") return deny(405);
    if (["X-GSC-Pilot", "X-GSC-Invitation", "X-GSC-Rehearsal"].some(h => req.headers.has(h)))
      return deny(403);
    // A pause or a bad allowance must never strand access or erasure requests.
    if (!separate(env) || (req.url === counts && !accepting(env))) return deny(503);
    return receiver.fetch(req, { ...env, ACCESS_ISSUER:"", ACCESS_AUD:"", ACCESS_EMAIL:"" });
  },

  async scheduled(controller, env) {
    if (controller.cron === "*/15 * * * *") {
      if (!separate(env)) throw Error("Missing independent stores");
      await checkDelivery(env);
      validateKeyring(env.KEYRING);
      const status = await env.PANEL_AUDIT.prepare(statusQuery).first();
      const paused = env.INGEST === "off" && env.DAILY_LIMIT === "0";
      if ((!paused && !accepting(env)) || operationalWarnings(status).length ||
          await env.DB.prepare("SELECT 1 FROM audit_fault LIMIT 1").first())
        throw Error("Telemetry monitoring failed");
      return;
    }
    if (controller.cron !== "5 0 * * *") throw Error("Unknown maintenance schedule");
    try {
      // Neither a pause nor a failure in one store should delay expiry elsewhere.
      await purgeStores(env.DB, env.ERASURE_LEDGER, date(Date.now()));
      if (!separate(env)) throw Error("Missing independent stores");
      await verifyLedger(env);
      await heartbeat(env, "last_success");
    } catch {
      await heartbeat(env, "last_failure").catch(() => {});
      throw Error("Telemetry maintenance failed");
    }
  },
} satisfies ExportedHandler<ProductionEnv>;

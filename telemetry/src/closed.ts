import { date, purge, purgeLedger } from "./retention";
import { checkMaintenance, inventoryQuery, ledgerQuery, statusQuery } from "./health";

// Maintenance only. No request can reach a parser, country lookup, D1 or the
// dashboard, even if a route or the intake variables change by mistake.
export default {
  fetch() {
    return new Response(null, {
      status: 403,
      headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  },
  async scheduled(controller, env) {
    // Never let a probe erase evidence, renew a heartbeat or impersonate a purge.
    if (controller.cron === "*/15 * * * *") {
      try {
        validate(env);
        const [status, inventory, ledger] = await Promise.all([
          env.PANEL_AUDIT.prepare(statusQuery).first(),
          env.DB.prepare(inventoryQuery).first(),
          env.ERASURE_LEDGER.prepare(ledgerQuery).first(),
        ]);
        if (checkMaintenance(status, { ...inventory, ...ledger }).length) throw Error();
      } catch {
        throw Error("Closed telemetry audit failed");
      }
      return;
    }
    if (controller.cron !== "5 0 * * *") throw Error("Unknown maintenance schedule");
    try {
      // Each store must still expire its rows if the other is unavailable.
      // Closed maintenance never copies restored keys into the independent ledger.
      const day = date(Date.now());
      const jobs = await Promise.allSettled([purge(env.DB, day), purgeLedger(env.ERASURE_LEDGER, day)]);
      if (jobs.some(job => job.status === "rejected")) throw Error();
      validate(env);
      await heartbeat(env.PANEL_AUDIT, "last_success");
    } catch {
      // The invocation must fail even when the audit archive is also down.
      await heartbeat(env.PANEL_AUDIT, "last_failure").catch(() => {});
      throw Error("Telemetry maintenance failed");
    }
  },
} satisfies ExportedHandler<ProductionEnv>;

function validate(env: ProductionEnv) {
  if (env.INGEST !== "off" || env.DAILY_LIMIT !== "0" || !env.ERASURE_LEDGER ||
      new Set([env.DB, env.PANEL_AUDIT, env.ERASURE_LEDGER]).size !== 3 ||
      !/^v1:[a-f0-9]{64}$/.test(env.KEYRING)) throw Error("Invalid closed configuration");
}

async function heartbeat(archive: D1Database, column: "last_success" | "last_failure") {
  const result = await archive.prepare(
    `INSERT INTO retention_status(singleton,${column}) VALUES(1,?)
     ON CONFLICT(singleton) DO UPDATE SET ${column}=excluded.${column}`
  ).bind(new Date(Date.now()).toISOString()).run();
  if (!result.success || result.meta.changes !== 1) throw Error("Heartbeat unavailable");
}

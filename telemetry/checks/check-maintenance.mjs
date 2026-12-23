// Deliberately read-only and opt-in. Never run against a public, accepting receiver.
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const auditQuery = `SELECT events AS views, unattributed, failures, incomplete,
  (SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='panel_events'
    AND name IN ('panel_append','panel_no_update','panel_no_delete')) AS guards
  FROM panel_audit_health`;

export function auditWarnings(status) {
  const warnings=[];
  if(status?.guards!==3) warnings.push("audit-guards-missing");
  if(status?.unattributed!==0) warnings.push("audit-unattributed");
  if(status?.incomplete!==0) warnings.push("audit-incomplete");
  if(status?.failures!==0) warnings.push("audit-read-failed");
  return warnings;
}

export function checkMaintenance(status, inventory, now = Date.now()) {
  const success = Date.parse(status?.last_success);
  const failure = Date.parse(status?.last_failure);
  const alerts = auditWarnings(status);
  if (!Number.isFinite(success)) alerts.push("no-success");
  else if (success > now + 60_000 || now - success > 26 * 3600_000) alerts.push("stale-or-future");
  if (status?.last_failure !== null && (!Number.isFinite(failure) ||
      !Number.isFinite(success) || failure >= success)) alerts.push("purge-failed");
  if (status?.views !== 0) alerts.push("unexpected-panel-activity");
  if (inventory?.first_country !== 1) alerts.push("country-migration-missing");
  if (!["marks","suppressed","totals","coverage","budget","snapshots"].every(k=>inventory?.[k]===0)) {
    alerts.push("unexpected-data");
  }
  return alerts;
}

const root = fileURLToPath(new URL("../",import.meta.url));
function read(binding, sql) {
  const text = execFileSync(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "d1", "execute", binding,
    "--config", "wrangler.production.jsonc", "--remote", "--json", "--command", sql,
  ], {cwd:root, env:{...process.env, WRANGLER_SEND_METRICS:"false"}, timeout:45_000,
    stdio:["ignore","pipe","pipe"], encoding:"utf8"});
  const result = JSON.parse(text);
  if (result.length !== 1 || !result[0].success || result[0].results?.length !== 1) throw Error("Missing result");
  return result[0].results[0];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const status=read("PANEL_AUDIT",`SELECT health.*,
      (SELECT last_success FROM retention_status) AS last_success,
      (SELECT last_failure FROM retention_status) AS last_failure FROM (${auditQuery}) AS health`);
    const inventory=read("DB",`SELECT (SELECT count(*) FROM seen) AS marks,
      (SELECT count(*) FROM suppressed) AS suppressed, (SELECT count(*) FROM totals) AS totals,
      (SELECT count(*) FROM coverage) AS coverage, (SELECT count(*) FROM budget) AS budget,
      (SELECT count(*) FROM npm_windows) AS snapshots,
      (SELECT count(*) FROM d1_migrations WHERE name='0002_first_country.sql') AS first_country`);
    const alerts=checkMaintenance(status,inventory);
    if (alerts.length) {
      console.error("Closed receiver alert:", alerts.join(", "));
      process.exitCode=1;
    } else console.log("Statistics empty. Audit guards and country migration present. Latest purge succeeded at", new Date(status.last_success).toISOString());
  } catch {
    console.error("Closed receiver status unavailable. Check Cloudflare access and both D1 bindings.");
    process.exitCode=2;
  }
}

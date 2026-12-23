// Deliberately read-only and opt-in. Never run against a public, accepting receiver.
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export function checkMaintenance(status, inventory, now = Date.now()) {
  const success = Date.parse(status?.last_success);
  const failure = Date.parse(status?.last_failure);
  const alerts = [];
  if (!Number.isFinite(success)) alerts.push("no-success");
  else if (success > now + 60_000 || now - success > 26 * 3600_000) alerts.push("stale-or-future");
  if (status?.last_failure !== null && (!Number.isFinite(failure) ||
      !Number.isFinite(success) || failure >= success)) alerts.push("purge-failed");
  if (status?.views !== 0) alerts.push("unexpected-panel-activity");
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
    const status=read("PANEL_AUDIT",`SELECT (SELECT count(*) FROM panel_events) AS views,
      (SELECT last_success FROM retention_status) AS last_success,
      (SELECT last_failure FROM retention_status) AS last_failure`);
    const inventory=read("DB",`SELECT (SELECT count(*) FROM seen) AS marks,
      (SELECT count(*) FROM suppressed) AS suppressed, (SELECT count(*) FROM totals) AS totals,
      (SELECT count(*) FROM coverage) AS coverage, (SELECT count(*) FROM budget) AS budget,
      (SELECT count(*) FROM npm_windows) AS snapshots`);
    const alerts=checkMaintenance(status,inventory);
    if (alerts.length) {
      console.error("Closed receiver alert:", alerts.join(", "));
      process.exitCode=1;
    } else console.log("Storage empty. Latest purge succeeded at", new Date(status.last_success).toISOString());
  } catch {
    console.error("Closed receiver status unavailable. Check Cloudflare access and both D1 bindings.");
    process.exitCode=2;
  }
}

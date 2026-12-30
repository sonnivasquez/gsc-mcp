// Deliberately read-only and opt-in. Never run against a public, accepting receiver.
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { checkMaintenance, inventoryQuery, ledgerQuery, statusQuery } from "../src/health.ts";

const root = fileURLToPath(new URL("../",import.meta.url));

// This stricter check is only for a cutover with three empty, closed stores.
// A 0002 installation can still pass the existing scheduled maintenance probe.
export async function deliveryWarnings(query) {
  const schema=await query(`SELECT
    (SELECT count(*) FROM d1_migrations WHERE name='0003_delivery.sql') AS installed,
    (SELECT count(*) FROM sqlite_master WHERE type='table'
      AND name IN ('pending_erasure','audit_fault')) AS tables_present,
    (SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='suppressed'
      AND name IN ('queue_erasure','queue_extended_erasure')) AS guards`);
  if (schema?.installed!==1 || schema.tables_present!==2) return ["delivery-migration-incomplete"];
  const alerts=[];
  if (schema.guards!==2) alerts.push("delivery-guards-missing");
  const state=await query(`SELECT EXISTS(SELECT 1 FROM pending_erasure) AS pending,
    EXISTS(SELECT 1 FROM audit_fault) AS fault`);
  if (state?.pending!==0) alerts.push("pending-delivery");
  if (state?.fault!==0) alerts.push("panel-audit-fault");
  return alerts;
}

export async function consentWarnings(query) {
  const schema=await query(`SELECT
    (SELECT count(*) FROM d1_migrations WHERE name='0004_consent.sql') AS installed,
    (SELECT count(*) FROM sqlite_master WHERE type='table'
      AND name IN ('consents','first_groups')) AS tables_present,
    (SELECT count(*) FROM sqlite_master WHERE type='trigger' AND
      ((tbl_name='seen' AND name IN ('rotate_consent','retract_mark','retract_first'))
      OR (tbl_name='intake' AND name='count_once'))) AS guards`);
  if (schema?.installed!==1 || schema.tables_present!==2 || schema.guards!==4)
    return ["consent-migration-incomplete"];
  const state=await query(`SELECT EXISTS(SELECT 1 FROM consents) AS grants,
    EXISTS(SELECT 1 FROM first_groups) AS groups_present`);
  return state?.grants===0 && state.groups_present===0 ? [] : ["unexpected-consent-data"];
}

function read(binding, sql) {
  const text = execFileSync(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "d1", "execute", binding,
    "--config", "wrangler.production.jsonc", "--remote", "--json", "--command", sql,
  ], {cwd:root, env:{...process.env, WRANGLER_WRITE_LOGS:"false", WRANGLER_SEND_METRICS:"false"}, timeout:45_000,
    stdio:["ignore","pipe","pipe"], encoding:"utf8"});
  const result = JSON.parse(text);
  if (result.length !== 1 || !result[0].success || result[0].results?.length !== 1) throw Error("Missing result");
  return result[0].results[0];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const prepared=process.argv[2]==="--prepared";
  if (process.argv.length!==(prepared ? 3 : 2)) throw Error("Expected no arguments or --prepared");
  try {
    const status=read("PANEL_AUDIT",statusQuery);
    const inventory=read("DB",inventoryQuery);
    const ledger=read("ERASURE_LEDGER",ledgerQuery);
    const alerts=checkMaintenance(status,{...inventory,...ledger});
    if (prepared) {
      alerts.push(...await deliveryWarnings(sql=>read("DB",sql)));
      alerts.push(...await consentWarnings(sql=>read("DB",sql)));
    }
    if (alerts.length) {
      console.error("Closed receiver alert:", alerts.join(", "));
      process.exitCode=1;
    } else {
      console.log("Statistics, panel and erasure ledger empty. Audit guards, country migration and expiry index present. Latest purge succeeded at", new Date(status.last_success).toISOString());
      if (prepared) console.log("Delivery and consent migrations and triggers present. No pending erasures or panel faults.");
    }
  } catch {
    console.error("Closed receiver status unavailable. Check Cloudflare access and all three D1 bindings.");
    process.exitCode=2;
  }
}

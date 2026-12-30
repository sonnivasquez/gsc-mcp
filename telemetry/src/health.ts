// Shared by the read-only scheduled check and the operator CLI.
type Row = Record<string, unknown> | null;

export const auditQuery = `SELECT events AS views, unattributed, failures, incomplete,
  (SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='panel_events'
    AND name IN ('panel_append','panel_no_update','panel_no_delete')) AS guards
  FROM panel_audit_health`;

export function auditWarnings(status: Row) {
  const warnings=[];
  if(status?.guards!==3) warnings.push("audit-guards-missing");
  if(status?.unattributed!==0) warnings.push("audit-unattributed");
  if(status?.incomplete!==0) warnings.push("audit-incomplete");
  if(status?.failures!==0) warnings.push("audit-read-failed");
  return warnings;
}

// The public receiver also checks purge freshness, but populated tables are
// expected there. Only the maintenance-only profile requires an empty store.
export function operationalWarnings(status: Row, now = Date.now()) {
  const success = Date.parse(String(status?.last_success));
  const failure = Date.parse(String(status?.last_failure));
  const alerts = auditWarnings(status);
  if (!Number.isFinite(success)) alerts.push("no-success");
  else if (success > now + 60_000 || now - success > 26 * 3600_000) alerts.push("stale-or-future");
  if (status?.last_failure !== null && (!Number.isFinite(failure) ||
      !Number.isFinite(success) || failure >= success)) alerts.push("purge-failed");
  return alerts;
}

export function checkMaintenance(status: Row, inventory: Row, now = Date.now()) {
  const alerts = operationalWarnings(status, now);
  if (status?.views !== 0) alerts.push("unexpected-panel-activity");
  if (inventory?.first_country !== 1) alerts.push("country-migration-missing");
  if (inventory?.expiry_index !== 1) alerts.push("ledger-index-missing");
  if (inventory?.erasures !== 0) alerts.push("unexpected-erasures");
  if (!["marks","suppressed","totals","coverage","budget","snapshots"].every(k=>inventory?.[k]===0)) {
    alerts.push("unexpected-data");
  }
  return alerts;
}

export const statusQuery = `SELECT health.*,
      (SELECT last_success FROM retention_status) AS last_success,
      (SELECT last_failure FROM retention_status) AS last_failure FROM (${auditQuery}) AS health`;

// Only check presence. Never scan or return unexpected analytics.
export const inventoryQuery = `SELECT EXISTS(SELECT 1 FROM seen) AS marks,
      EXISTS(SELECT 1 FROM suppressed) AS suppressed, EXISTS(SELECT 1 FROM totals) AS totals,
      EXISTS(SELECT 1 FROM coverage) AS coverage, EXISTS(SELECT 1 FROM budget) AS budget,
      EXISTS(SELECT 1 FROM npm_windows) AS snapshots,
      (SELECT count(*) FROM d1_migrations WHERE name='0002_first_country.sql') AS first_country`;

// No key material or expiry values are returned to the operator.
export const ledgerQuery = `SELECT EXISTS(SELECT 1 FROM erasures) AS erasures,
      (SELECT count(*) FROM sqlite_master WHERE type='index' AND tbl_name='erasures'
        AND name='erasure_expiry') AS expiry_index`;

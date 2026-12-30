export function date(ms: number) { return new Date(ms).toISOString().slice(0, 10); }

async function purgeLedger(db: D1Database, day: string) {
  const result = await db.prepare("DELETE FROM erasures WHERE expires<=?").bind(day).run();
  if (!result.success) throw Error("Ledger expiry failed");
}

export async function purge(db: D1Database, day: string) {
  // Conservative retention. Longer-lived product aggregates require
  // an irreversibility review. npm contains only public 7-day snapshots.
  const results = await db.batch([
    db.prepare("DELETE FROM seen WHERE day<=date(?,'-90 days')").bind(day),
    db.prepare("DELETE FROM suppressed WHERE expires<=?").bind(day),
    db.prepare("DELETE FROM totals WHERE day<=date(?,'-90 days')").bind(day),
    // Match the dashboard's 63 closed UTC days and retain today's deletion flags.
    db.prepare("DELETE FROM coverage WHERE day<date(?,'-63 days')").bind(day),
    // Today's enforcement and one closed day for the operator's quota review.
    db.prepare("DELETE FROM budget WHERE day<date(?,'-1 day')").bind(day),
    db.prepare("DELETE FROM npm_windows WHERE cutoff<=date(?,'-13 months')").bind(day),
  ]);
  if (results.some(result => !result.success)) throw Error("Statistics expiry failed");
}

export async function purgeStores(db: D1Database, ledger: D1Database, day: string) {
  // A failure in either store must not extend retention in the other one.
  const jobs = await Promise.allSettled([purge(db, day), purgeLedger(ledger, day)]);
  if (jobs.some(job => job.status === "rejected")) throw Error("Telemetry expiry failed");
}

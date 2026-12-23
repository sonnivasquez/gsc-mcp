export function date(ms: number) { return new Date(ms).toISOString().slice(0, 10); }

export async function purgeLedger(db: D1Database, day: string) {
  const result = await db.prepare("DELETE FROM erasures WHERE expires<=?").bind(day).run();
  if (!result.success) throw Error("Ledger expiry failed");
}

export async function purge(db: D1Database, day: string) {
  // Conservative retention. Longer-lived product aggregates require
  // an irreversibility review. npm contains only public 7-day snapshots.
  await db.batch([
    db.prepare("DELETE FROM seen WHERE day<=date(?,'-90 days')").bind(day),
    db.prepare("DELETE FROM suppressed WHERE expires<=?").bind(day),
    db.prepare("DELETE FROM totals WHERE day<=date(?,'-90 days')").bind(day),
    db.prepare("DELETE FROM coverage WHERE day<=date(?,'-90 days')").bind(day),
    db.prepare("DELETE FROM budget WHERE day<=date(?,'-90 days')").bind(day),
    db.prepare("DELETE FROM npm_windows WHERE cutoff<=date(?,'-13 months')").bind(day),
  ]);
}

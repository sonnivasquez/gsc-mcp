type Suppression = { k: string; expires: string };
type Delivery = Pick<Env, "DB" | "ERASURE_LEDGER" | "PANEL_AUDIT">;

const limit = 32;

// A partial migration must never produce a successful public erasure that
// leaves the declaration or its contribution behind.
const retractionGuards = `SELECT count(*) FROM sqlite_master WHERE type='trigger'
  AND tbl_name='seen' AND name IN ('retract_mark','retract_first')`;

export async function requireRetraction(db: D1Database) {
  if (await db.prepare(retractionGuards).first<number>("count(*)") !== 2)
    throw Error("Retraction unavailable");
}

// Never acknowledge a deletion until all writer versions have been mirrored.
// Retries copy the original expiry, including after a crash between databases.
export async function deliver(env: Delivery, keys?: string[]) {
  const { DB: db, ERASURE_LEDGER: ledger } = env;
  if (!ledger || ledger === db || ledger === env.PANEL_AUDIT) throw Error("Ledger unavailable");
  const pending = `SELECT k,expires FROM pending_erasure CROSS JOIN suppressed USING(k)
    WHERE expires>? ORDER BY pending_erasure.k LIMIT ?`;
  const sql = keys
    ? "SELECT k,expires FROM suppressed WHERE k IN (" + keys.map(() => "?").join(",") + ")"
    : pending;
  const day = new Date(Date.now()).toISOString().slice(0,10);
  const [source] = await db.batch<Suppression>([db.prepare(sql).bind(...(keys ?? [day,limit]))]);
  const rows = source.results;
  if (!source.success || (keys && rows.length !== keys.length)) throw Error("Missing suppression");
  if (!rows.length) return;
  const stored = await ledger.batch<Suppression>(rows.map(({k,expires}) => ledger.prepare(
    `INSERT INTO erasures(k,expires) VALUES(?,?)
     ON CONFLICT(k) DO UPDATE SET expires=max(expires,excluded.expires) RETURNING k,expires`
  ).bind(k,expires)));
  if (stored.length !== rows.length || stored.some(({ success, results }, i) => !success ||
      results.length !== 1 || results[0].k !== rows[i].k || results[0].expires < rows[i].expires)) {
    throw Error("Incomplete suppression delivery");
  }
  // A concurrent extension must remain pending if we sent the earlier date.
  await db.batch(rows.map(({k,expires}) => db.prepare(
    "DELETE FROM pending_erasure WHERE k=? AND EXISTS(SELECT 1 FROM suppressed WHERE k=? AND expires=?)"
  ).bind(k,k,expires)));
}

export async function verifyLedger(env: Delivery) {
  await checkDelivery(env);
  // A lost or restored ledger can be empty even after the queue was drained.
  // This coarse check cannot certify a recovery cutoff. Compare all keys there.
  const [source, mirrored] = await Promise.all([
    env.DB.prepare("SELECT count(*) n FROM suppressed").first<number>("n"),
    env.ERASURE_LEDGER.prepare("SELECT count(*) n FROM erasures").first<number>("n"),
  ]);
  if (source === null || source !== mirrored) throw Error("Ledger totals differ");
}

export async function checkDelivery(env: Delivery) {
  await deliver(env);
  const [status, ledger] = await Promise.all([
    env.DB.prepare(`SELECT EXISTS(SELECT 1 FROM pending_erasure) pending,
      (${retractionGuards}) retractions,
      (SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='suppressed'
        AND name IN ('queue_erasure','queue_extended_erasure')) guards`).first(),
    env.ERASURE_LEDGER.prepare("SELECT 1 FROM erasures LIMIT 1").all(),
  ]);
  if (!ledger.success || status?.guards !== 2 || status.retractions !== 2 || status.pending !== 0) {
    throw Error("Suppression delivery unavailable");
  }
}

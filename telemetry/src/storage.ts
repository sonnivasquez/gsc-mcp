import type { CountsV1 } from "../../src/telemetry/contract";
import { domains, eraseProof, maxRecords, readProof, report } from "../../src/telemetry/rights";
import type { Admission } from "./admission";

type StorageEnv = Pick<Env, "KEYRING" | "DB">;

const utf8 = new TextEncoder();
function hex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, "0")).join("");
}
function bytes(value: string) {
  return Uint8Array.from(value.match(/../g)!, pair => parseInt(pair, 16));
}

async function digest(prefix: string, secret: string) {
  const domain = utf8.encode(prefix);
  const data = new Uint8Array(domain.length + 32);
  data.set(domain);
  data.set(bytes(secret), domain.length);
  return hex(await crypto.subtle.digest("SHA-256", data));
}

export async function deletionId(json: string) {
  const proof = eraseProof.parse(JSON.parse(json));
  if (!proof.id_version) return digest(domains.legacy, proof.deletion_secret);
  return digest(domains.installation, await digest(domains.access, proof.deletion_secret));
}

export async function accessId(json: string) {
  const proof = readProof.parse(JSON.parse(json));
  return digest(domains.installation, proof.access_secret);
}

// Active key first. Keep previous versions for the entire recovery window.
// Raw IDs and key material are never sent to D1.
async function derive(ring: string, id: string) {
  const entries = ring.split(",");
  if (!entries.length || entries.length > 4 || new Set(entries.map(e => e.split(":")[0])).size !== entries.length)
    throw Error("Invalid key versions");
  return Promise.all(entries.map(async entry => {
    if (!/^v[1-9][0-9]{0,5}:[a-f0-9]{64}$/.test(entry)) throw Error("Invalid key");
    const [v, secret] = entry.split(":");
    const key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return v + ":" + hex(await crypto.subtle.sign("HMAC", key, utf8.encode(id)));
  }));
}

export function date(ms: number) { return new Date(ms).toISOString().slice(0, 10); }

export async function linkedRecords(env: StorageEnv, id: string, day: string) {
  const keys = await derive(env.KEYRING, id);
  const list = keys.map(() => "?").join(",");
  // The date filter also applies before daily expiry and after any missed run.
  const [rows] = await env.DB.batch([env.DB.prepare(
    `SELECT day,metric,period,dimension,eligible FROM seen
     WHERE k IN (${list}) AND day>date(?,'-90 days') AND day<=?
     AND NOT EXISTS (SELECT 1 FROM suppressed WHERE k IN (${list}) AND expires>?)
     ORDER BY day,metric,period,dimension LIMIT ?`
  ).bind(...keys, day, day, ...keys, day, maxRecords + 1)]);
  if (rows.results.length > maxRecords) return;
  return report.parse({ records: rows.results });
}

export async function ingest(env: StorageEnv, batch: CountsV1, country: string, day: string, limit: number, seat?: Admission) {
  const [current, ...old] = await derive(env.KEYRING, batch.installation_id);
  const db = env.DB;
  const writes: D1PreparedStatement[] = [];
  // Keep rotations inside the same quota guard as new observations. Rejected
  // batches must not migrate keys or create suppression rows.
  const price = batch.counts.length;
  const fits = "coalesce((SELECT used FROM budget WHERE day=?),0)+?<=?";
  if (seat && Date.now() >= seat.until) throw Error("trial_denied");
  if (old.length) {
    const previous = old.map(() => "?").join(",");
    if (seat) {
      writes.push(db.prepare(`UPDATE trial_seats SET k=? WHERE k IN (${previous}) AND ${fits}`)
        .bind(current, ...old, day, price, limit));
    }
    writes.push(db.prepare(`UPDATE seen SET k=? WHERE k IN (${previous}) AND ${fits}`)
      .bind(current, ...old, day, price, limit));
    writes.push(db.prepare(`INSERT INTO suppressed SELECT ?,max(expires) FROM suppressed
      WHERE k IN (${previous}) AND ${fits} HAVING max(expires)>?
      ON CONFLICT(k) DO UPDATE SET expires=max(expires,excluded.expires)`).bind(current, ...old, day, price, limit, day));
  }
  if (seat) {
    // The trial-only trigger aborts the entire transaction on a late batch,
    // a copied invitation with a new ID or a spent slot. No raw token in D1.
    writes.push(db.prepare(`INSERT INTO trial_admission(slot,k,ends) SELECT ?,?,? WHERE ${fits}`)
      .bind(seat.slot, current, seat.until / 1000, day, price, limit));
  }
  // A conditional insert gates the whole batch. The budget counter is
  // advanced last in this same transaction, including for valid replays.
  // Bind at most eight signals in one statement. The intake trigger still
  // sees one row per signal. Activation must follow both prerequisite rows.
  const fields: string[] = [];
  for (const item of batch.counts) {
    const dimension = "version" in item ? item.version : "client" in item ? item.client : "";
    const geographic = item.metric === "first_seen" || item.metric === "active_week";
    fields.push(item.metric, item.period, dimension, "origin" in item ? item.origin : "",
      geographic ? country : "");
  }
  const values = Array(price).fill("(?,?,?,?,?)").join(",");
  const order = batch.counts.some(item => item.metric === "activated_7d")
    ? " ORDER BY metric='activated_7d'" : "";
  writes.push(db.prepare(`WITH signals(metric,period,dimension,origin,country) AS (VALUES ${values})
    INSERT INTO intake SELECT ?,metric,period,dimension,?,origin,country FROM signals
    WHERE ${fits}${order}`)
    .bind(...fields, current, day, day, price, limit));
  writes.push(db.prepare(`INSERT INTO budget(day,used) SELECT ?,? WHERE ?<=?
    ON CONFLICT(day) DO UPDATE SET used=used+excluded.used WHERE used+excluded.used<=?
    RETURNING used`).bind(day, price, price, limit, limit));
  const result = await db.batch<{ used: number }>(writes);
  return result.at(-1)?.results[0]?.used;
}

export async function erase(env: StorageEnv, id: string, day: string, trial = false) {
  const keys = await derive(env.KEYRING, id);
  const list = keys.map(() => "?").join(",");
  const db = env.DB;
  await db.batch([
    ...(trial ? [db.prepare(`UPDATE trial_seats SET k=NULL WHERE k IN (${list})`).bind(...keys)] : []),
    ...keys.map(k => db.prepare(`INSERT INTO suppressed VALUES(?,date(?,'+90 days'))
      ON CONFLICT(k) DO UPDATE SET expires=max(expires,excluded.expires)`).bind(k, day)),
    db.prepare(`INSERT INTO coverage(day,verified) SELECT DISTINCT day,0 FROM seen WHERE k IN (${list})
      ON CONFLICT(day) DO UPDATE SET verified=0`).bind(...keys),
    db.prepare("DELETE FROM seen WHERE k IN (" + list + ")").bind(...keys),
  ]);
}

export async function purge(db: D1Database, day: string) {
  // Conservative pilot retention. Longer-lived product aggregates require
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

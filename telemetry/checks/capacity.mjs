// Offline only. Exercise the release markers, Worker, migration and D1 accounting
// in an ephemeral runtime. No profile, credential, Cloudflare API or real traffic.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance } from "../../dist/telemetry/markers.js";
import { day, choice, derive, runtime, secret, url } from "./runtime.mjs";

const config = JSON.parse(readFileSync(new URL("../wrangler.pilot.jsonc", import.meta.url)));
const allowance = Number(config.vars.DAILY_LIMIT);
assert.equal(allowance, 1000, "Review the capacity scenarios before changing the daily allowance");
const now = Date.parse(day + "T12:00:00Z");
const DAY = 86400000;
const base = { now, client:"codex", origin:"unknown", version:"1.4.0", connected:true, success:true };

// Worst request count for one connection followed by a separate first success.
// Local deduplication makes more successes on the same client cost nothing.
function activity(daysAgo, secondClient = false) {
  const previous = daysAgo ? advance(undefined, { ...base, now:now-daysAgo*DAY }).next : undefined;
  const connected = advance(previous, { ...base, success:false });
  const active = advance(connected.next, { ...base, connected:false });
  assert.deepEqual(advance(active.next, base).counts, []);
  const batches = [connected.counts, active.counts];
  if (secondClient) batches.push(advance(active.next, { ...base, client:"cursor" }).counts);
  return batches;
}

const scenarios = {
  first: activity(0), firstTwoClients: activity(0, true),
  sameWeek: activity(1), newWeek: activity(7), newMonthAndWeek: activity(30),
};
const cost = batches => batches.reduce((n, batch) => n + batch.length, 0);
const costs = Object.fromEntries(Object.entries(scenarios).map(([name,batches]) => [name,cost(batches)]));
assert.deepEqual(costs, {first:7, firstTwoClients:8, sameWeek:2, newWeek:5, newMonthAndWeek:6});
console.table(Object.entries(scenarios).map(([name,batches]) => ({
  name, requests:batches.length, increments:cost(batches),
  complete:Math.floor(allowance/cost(batches)), for1000:1000*cost(batches),
})));

// Repeat a known 10-directory mix, interleaving returning and first-time activity.
// This models a daily total. It deliberately isolates the transactional daily
// budget from the separate short-window rate limiter tested by checks/local.mjs.
const mix = ["first","sameWeek","newWeek","sameWeek","newWeek",
  "sameWeek","newWeek","sameWeek","newWeek","newWeek"].map(name => scenarios[name]);
assert.equal(mix.reduce((n,batches) => n+cost(batches),0),40);
const { db, mf, send, panel, audit, ledger } = await runtime({
  DAILY_LIMIT:String(allowance), TEST_CAPACITY:true, VERSIONS:config.vars.VERSIONS,
}, 5000);
const usage = {};
async function measure(label, request, expected) {
  const res = await request;
  assert.equal(res.status, expected, label);
  const [read, written] = res.headers.get("x-test-rows").split(",").map(Number);
  const acc = usage[label] ??= { calls:0, read:0, written:0 };
  acc.calls++;
  acc.read += read;
  acc.written += written;
  await res.body?.cancel();
}
const scalar = sql => db.prepare(sql).first("n");
try {
  // Stress the index for the 28-day panel with every historical increment
  // assigned to a different connected directory. Populate 90 previous days.
  const seed = `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<?)
    INSERT INTO seen(k,metric,period,dimension,day)
    SELECT 'v1:' || lower(hex(randomblob(32))), 'connected_day', ?, '', ? FROM seq`;
  for (let age=90; age>0; age-=5) {
    await db.batch(Array.from({length:5}, (_,i) => {
      const date = new Date(now-(age-i)*DAY).toISOString().slice(0,10);
      return db.prepare(seed).bind(allowance, date, date);
    }));
  }
  assert.equal(await scalar("SELECT count(*) n FROM seen"),90*allowance);
  // Simulate one valid declaration per distinct directory and the matching
  // rollups so storage and expiry account for the complete public schema.
  await db.batch([
    db.prepare("INSERT INTO consents SELECT k,6,'en','opt_in',day,day FROM seen"),
    db.prepare("INSERT INTO totals SELECT metric,period,'base',dimension,count(*),day FROM seen GROUP BY day"),
  ]);
  assert.equal(await scalar("SELECT count(*) n FROM consents"),90*allowance);
  const [size] = await db.batch([db.prepare("SELECT 1")]);
  console.log("D1 bytes with 90,000 connection marks:", size.meta.size_after);
  await measure("incompletePanel", panel(), 200);
  assert.ok(usage.incompletePanel.read < 100, "Do not scan hidden 28-day installation counts");
  await db.prepare(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<28)
    INSERT INTO coverage(day,verified) SELECT date(?,'-'||n||' days'),1 FROM seq`).bind(day).run();
  await measure("verifiedPanel", panel(), 200);
  assert.ok(usage.verifiedPanel.read >= 28*allowance);
  const auditCount = await audit.prepare("SELECT count(*) n FROM panel_events").first("n");
  assert.equal(auditCount, 4);
  console.log("Separate audit events for two dashboard views:", auditCount);
  await measure("expiry", mf.dispatchFetch(url+"/_test/purge"), 204);
  assert.equal(await scalar("SELECT count(*) n FROM seen"),89*allowance);

  const proofs = [];
  for (let i=0; i<1000; i++) {
    const key = secret();
    const id = derive(key);
    const accepted = i < 250;
    if (accepted) proofs.push(key);
    for (const [index,counts] of mix[i%mix.length].entries()) {
      await measure(accepted ? "accepted" : "overBudget",
        send("/v1/counts", {schema:2, consent:index===0 ? choice : undefined, installation_id:id, counts}), accepted ? 204 : 429);
    }
  }
  assert.equal(await scalar("SELECT used n FROM budget"),allowance);
  assert.equal(await scalar("SELECT count(*) n FROM seen"),90*allowance);
  assert.equal(usage.overBudget.calls,1500);
  assert.equal(usage.overBudget.written,0);
  assert.ok(usage.overBudget.read <= 4*usage.overBudget.calls,
    "Rejected batches should read the budget once per statement, not once per signal");
  for (const deletion_secret of proofs) {
    await measure("delete",send("/v1/delete",{deletion_secret}),204);
  }
  assert.equal(await scalar("SELECT count(*) n FROM seen"),89*allowance);
  assert.equal(await scalar("SELECT count(*) n FROM consents"),89*allowance);
  assert.equal(await scalar("SELECT sum(n) n FROM totals"),89*allowance);
  assert.equal(await scalar("SELECT count(*) n FROM first_groups"),0);
  assert.equal(await scalar("SELECT count(*) n FROM suppressed"),proofs.length);
  assert.equal(await scalar("SELECT count(*) n FROM pending_erasure"),0);
  assert.equal(await ledger.prepare("SELECT count(*) n FROM erasures").first("n"),proofs.length);
  console.table(usage);
} finally {
  await mf.dispose();
}

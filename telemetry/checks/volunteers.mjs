// Offline only. Build real private clients with disposable credentials and run
// the actual session, exporter and volunteer Worker against isolated D1.
import assert from "node:assert/strict";
import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { trialManifest } from "../../dist/telemetry/distribution.js";
import { parseTrial } from "../../dist/telemetry/trial.js";
import { sessionIdentity as publicIdentity } from "../../dist/telemetry/preferences.js";
import { countsURL as publicURL } from "../../dist/telemetry/policy.js";
import { report } from "../../dist/telemetry/rights.js";
import { prepareTrial } from "../prepare-trial.mjs";
import { derive, runtime, secret } from "./runtime.mjs";

const DAY = 86400000;
const start = Date.parse("2026-12-14T00:00:00-05:00");
const end = start + 7 * DAY;
const iso = ms => new Date(ms).toISOString();
const utc = ms => iso(ms).replace(".000Z","Z");
const date = ms => iso(ms).slice(0,10);
const clients = ["codex","cursor"];
const keyFile = ".gsc-telemetry.json.trial-key";
const header = key => ({ "X-GSC-Invitation": key });

function fixture(t, from = start) {
  const dir = prepareTrial(utc(from), clients);
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const manifest = readFileSync(join(dir,"receiver.json"),"utf8");
  const keys = clients.map(c => readFileSync(join(dir,c,keyFile),"utf8"));
  const load = createRequire(join(dir,"client","dist","index.js"));
  return { dir, manifest, keys, load };
}

async function worker(t, manifest, from = start, overrides = {}) {
  const f = await runtime({ TEST_TRIAL:true, INSTANT:iso(from), TRIAL_MANIFEST:manifest,
    DAILY_LIMIT:"1000", VERSIONS:"1.4.0", ...overrides });
  t.after(() => f.mf.dispose());
  return f;
}

function isolate(t, dir, now) {
  const env = { GSC_DATA_DIR:dir, CI:"0", DO_NOT_TRACK:"0", GSC_TELEMETRY:"1",
    GSC_TELEMETRY_DISABLED:"0", OTEL_SDK_DISABLED:"false" };
  const saved = { ...process.env };
  Object.assign(process.env, env);
  t.mock.method(Date, "now", now);
  t.after(() => {
    for (const k of Object.keys(env)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  return client => { process.env.GSC_DATA_DIR = join(dir,client); };
}

async function until(test) {
  for (let i=0; i<500; i++) {
    if (test()) return;
    await delay(10);
  }
  assert.fail("Timed out waiting for local submission");
}

test("private distribution isolates consent, requires two different families and never ships keys", async t => {
  assert.equal(trialManifest, null);
  assert.equal(publicURL,"https://telemetry.gscmcp.dev/v1/counts");
  for (const families of [["codex"],["codex","codex"],["cursor","other"],[...clients,"opencode"]]) {
    assert.throws(() => prepareTrial(utc(start), families));
  }
  assert.throws(() => prepareTrial("invalid", clients));
  const { dir, manifest, keys, load } = fixture(t);
  assert.equal(load("./telemetry/distribution.js").trialManifest,manifest);
  assert.equal(load("../package.json").private,true);
  assert.ok(keys.every(key => !manifest.includes(key)));
  const config = JSON.parse(manifest);
  assert.equal(parseTrial(manifest).until,end);
  assert.equal(parseTrial(JSON.stringify({ ...config, until:end+DAY })),undefined);
  config.seats[1].digest=config.seats[0].digest;
  assert.equal(parseTrial(JSON.stringify(config)),undefined);
  const { requestConsent, sessionIdentity } = load("./telemetry/preferences.js");
  const { startSession } = load("./telemetry/session.js");
  let clock = start-1;
  const select = isolate(t,dir,() => clock);
  const unexpected = () => assert.fail("No prompt or traffic outside admission");
  select("codex");
  assert.equal(await requestConsent(true,"es",unexpected),false);
  clock = start;
  select("no-invite");
  assert.equal(await requestConsent(true,"es",unexpected),false);
  select("codex");
  const file = join(dir,"codex",keyFile);
  writeFileSync(file,secret());
  assert.equal(await requestConsent(true,"es",unexpected),false);
  writeFileSync(file,keys[0]);
  if (process.platform !== "win32") {
    chmodSync(file,0o644);
    assert.equal(await requestConsent(true,"es",unexpected),false);
    chmodSync(file,0o600);
  }
  assert.equal(await requestConsent(false,"es",async () => false),false);
  assert.equal(await requestConsent(false,"es",unexpected),false);
  assert.equal(sessionIdentity(),undefined);
  assert.equal(await requestConsent(true,"es",async () => { clock=end; return true; }),false);
  clock=start;
  assert.ok(await requestConsent(true,"es",async () => true));
  assert.equal(publicIdentity(),undefined);
  assert.equal(startSession(unexpected,"cursor"),undefined);
  assert.equal(startSession(unexpected,"other"),undefined);
  writeFileSync(file,keys[1]);
  assert.equal(startSession(unexpected,"cursor"),undefined);
  writeFileSync(file,keys[0]);
  const requests = [];
  const record = async () => { requests.push(true); return new Response(null,{status:204}); };
  const session = startSession(record,"codex");
  assert.ok(session);
  renameSync(file,file+".removed");
  await delay(70);
  assert.equal(requests.length,0);
  session.close();
  renameSync(file+".removed",file);
  clock=end-500;
  let reason;
  const live = startSession((_, {signal}) => new Promise(resolve => {
    requests.push(true);
    signal.addEventListener("abort", () => { reason=signal.reason.name; resolve(new Response(null,{status:204})); },{once:true});
  }),"codex");
  try {
    await until(() => reason);
    assert.equal(reason,"AbortError");
    clock=end;
    live.success();
    assert.equal(startSession(record,"codex"),undefined);
    await delay(30);
    assert.equal(requests.length,1);
    assert.equal(sessionIdentity(),undefined);
  } finally { live.close(); }
});

test("two private MCP sessions over seven days, without a country gate or manual cutoff",
  { timeout:60000 }, async t => {
    const { dir, manifest, keys, load } = fixture(t);
    const { accessKeys, deleteTelemetry, disableTelemetry, requestConsent, sessionIdentity,
      telemetryStatus } = load("./telemetry/preferences.js");
    const { startSession } = load("./telemetry/session.js");
    const { db, mf, send, panel, change } = await worker(t,manifest);
    let clock = start;
    const select = isolate(t,dir,() => clock);
    const results = [];
    const access = [];
    async function receive(url, init) {
      const body = JSON.parse(init.body);
      const index = keys.indexOf(init.headers["X-GSC-Invitation"]);
      const response = await send("/v1/counts",body,index===0?"PE":"DE",init.headers);
      results.push({ url, index, status:response.status, fields:Object.keys(body).sort() });
      return response;
    }
    for (let day=0; day<7; day++) {
      clock=start+day*DAY;
      if (day) await change({ INSTANT:iso(clock) });
      for (const [i,client] of clients.entries()) {
        select(client);
        if (!day) {
          assert.equal(startSession(receive,client),undefined);
          assert.ok(await requestConsent(false,"es",async () => true));
          assert.deepEqual(accessKeys().keys,[]);
        }
        const n=results.length;
        const session=startSession(receive,client);
        try {
          session.success();
          await until(() => results.length>n);
          assert.deepEqual(results[n], { url:"https://trial.gscmcp.dev/v1/counts",
            index:i, status:204, fields:["counts","installation_id","schema"] });
          session.success();
          await delay(25);
          if (!day) access.push(accessKeys().keys[0]);
        } finally { session.close(); }
      }
    }
    assert.equal(results.length,14);
    assert.ok(access.every(Boolean) && access[0]!==access[1]);
    const count = table => db.prepare("SELECT COUNT(*) n FROM "+table).first("n");
    assert.equal(await count("trial_seats"),2);
    assert.equal(await db.prepare("SELECT COUNT(DISTINCT k) AS n FROM seen").first("n"),2);
    assert.deepEqual((await db.prepare("SELECT DISTINCT label FROM totals WHERE series='country' ORDER BY label").all()).results,
      [{label:"DE"},{label:"PE"}]);
    assert.equal(await db.prepare("SELECT SUM(used) AS n FROM budget").first("n"),38);
    const read = async access_secret => {
      const res = await send("/v1/access",{ access_secret });
      assert.equal(res.status,200);
      return report.parse(await res.json()).records;
    };
    const erase = async proof => (await send("/v1/delete",proof)).status===204;
    clock=end;
    await change({ INSTANT:iso(clock) });
    assert.equal((await telemetryStatus()).consent,false);
    assert.deepEqual(accessKeys().keys,[access[1]]);
    assert.equal(startSession(receive,"cursor"),undefined);
    assert.equal((await send("/v1/counts",{},"US",header(keys[1]))).status,403);
    assert.equal((await panel()).status,403);
    assert.deepEqual(await read(secret()),[]);
    for (const [i,key] of access.entries()) {
      const rows=await read(key);
      assert.equal(rows.length,19);
      assert.deepEqual(rows.filter(r=>r.metric==="active_client_week").map(r=>r.dimension),[clients[i]]);
    }
    // Read the same isolated fixture via the local-only dashboard to check
    // thresholding. The general receiver uses the simulated Access owner.
    await db.batch(Array.from({ length:28 }, (_,i) => db.prepare(
      "INSERT INTO coverage(day,verified) VALUES(?,1)").bind(date(end-(i+1)*DAY))));
    await change({ TEST_TRIAL:false, INGEST:"off" });
    const res=await panel();
    assert.equal(res.status,200);
    const html=await res.text();
    for (const label of ["Observadas","Activas diarias","Activas semanales"]) {
      assert.ok(html.includes(`<small>${label}</small><strong>—</strong>`));
    }
    assert.doesNotMatch(html,/<span>(Codex|Cursor|Perú|Alemania|v1\.4\.0)<\/span>/);
    await change({ TEST_TRIAL:true, TRIAL_MANIFEST:"" });
    select(clients[0]);
    await disableTelemetry();
    assert.equal(sessionIdentity(),undefined);
    assert.equal((await read(access[0])).length,19);
    assert.equal(await deleteTelemetry(async () => false),"pending");
    assert.equal((await telemetryStatus()).pending,true);
    assert.equal(await deleteTelemetry(erase),"deleted");
    assert.deepEqual(await read(access[0]),[]);
    assert.deepEqual(accessKeys().keys,[]);
    assert.equal((await read(access[1])).length,19);
    select(clients[1]);
    assert.equal(await deleteTelemetry(erase),"deleted");
    assert.deepEqual(await read(access[1]),[]);
    assert.equal(await count("seen"),0);
    assert.equal(await count("suppressed"),2);
    assert.equal(await db.prepare("SELECT COUNT(k) AS n FROM trial_seats").first("n"),0);
    await change({ INSTANT:iso(end+90*DAY) });
    await (await mf.getWorker()).scheduled();
    for (const table of ["seen","suppressed","totals","coverage","budget","trial_seats"]) {
      assert.equal(await count(table),0,table);
    }
    t.diagnostic("Offline only: 14 accepted batches, 38 increments, two suppressions, zero active marks.");
  });

test("the receiver checks scope and both clocks, even with intake switched on", async t => {
  const { manifest, keys } = fixture(t);
  const { send, db, change } = await worker(t,manifest,start-1);
  const id=secret();
  const post = (key, day, extra=[]) => send("/v1/counts",{
    schema:1, installation_id:id, counts:[{metric:"connected_day",period:date(day)},...extra],
  },"ZZ",key?header(key):{});
  assert.equal((await post(keys[0],start)).status,403);
  await change({ INSTANT:iso(start) });
  for (const key of [undefined,secret(),"bad"]) {
    assert.equal((await post(key,start)).status,403);
  }
  assert.equal((await post(keys[0],start,[{metric:"active_client_week",period:"2026-W51",client:"cursor"}])).status,403);
  assert.equal((await send("/v1/access",{access_secret:secret()},"PE",header(keys[0]))).status,403);
  for (const invalid of ["","{}",JSON.stringify({...JSON.parse(manifest),until:end+DAY})]) {
    await change({ TRIAL_MANIFEST:invalid });
    assert.equal((await post(keys[0],start)).status,403);
  }
  const config=JSON.parse(manifest);
  config.seats[0].revoked=true;
  await change({ TRIAL_MANIFEST:JSON.stringify(config) });
  assert.equal((await post(keys[0],start)).status,403);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM trial_seats").first("n"),0);
  assert.equal((await post(keys[1],start)).status,204);
  await change({ INSTANT:iso(end-1) });
  // The Worker still sees one millisecond left, but D1 receives a late write.
  await db.prepare("UPDATE fixture_clock SET t=?").bind(end/1000).run();
  assert.equal((await post(keys[1],end)).status,403);
  assert.equal(await db.prepare("SELECT SUM(used) n FROM budget").first("n"),1);
  await db.prepare("UPDATE fixture_clock SET t=?").bind(end/1000-1).run();
  assert.equal((await post(keys[1],end)).status,204);
  await change({ INSTANT:iso(end) });
  assert.equal((await post(keys[1],end)).status,403);
  assert.equal(await db.prepare("SELECT SUM(used) n FROM budget").first("n"),2);
});

test("concurrent copies cannot claim a third identity, including on key rotation", async t => {
  const from=Math.floor(Date.now()/1000)*1000-3600000;
  const { manifest, keys }=fixture(t,from);
  const ring="v1:"+secret();
  const { send, db, change }=await worker(t,manifest,from,{ REAL_DB_CLOCK:true, KEYRING:ring });
  const post = async (slot,id) => (await send("/v1/counts",{
    schema:1,installation_id:id,counts:[{ metric:"connected_day",period:date(from) }],
  },"US",header(keys[slot]))).status;
  const ids=[secret(),secret()];
  const race=await Promise.all(ids.map(id=>post(0,id)));
  assert.deepEqual([...race].sort(),[204,403]);
  const accepted=ids[race.indexOf(204)];
  assert.equal(await post(1,accepted),403);
  await change({ KEYRING:"v2:"+secret()+","+ring });
  assert.equal(await post(1,accepted),403);
  assert.equal(await post(0,accepted),204);
  assert.equal(await post(1,secret()),204);
  assert.equal(await post(0,secret()),403);
  assert.equal(await db.prepare("SELECT COUNT(DISTINCT k) n FROM seen").first("n"),2);
  assert.equal(await db.prepare("SELECT SUM(used) n FROM budget").first("n"),3);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM trial_seats").first("n"),2);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM trial_seats WHERE k LIKE 'v2:%'").first("n"),2);
  await db.prepare("DROP TRIGGER admit_trial").run();
  assert.equal(await post(0,secret()),503);
  assert.equal(await db.prepare("SELECT SUM(used) n FROM budget").first("n"),3);
});

test("erasure mid-trial closes the slot without retaining its link or blocking the other seat", async t => {
  const { manifest, keys }=fixture(t);
  const { send, db, change }=await worker(t,manifest);
  const proof=secret();
  const id=derive(proof);
  const post=async (slot,installation_id) => (await send("/v1/counts",{
    schema:1,installation_id,counts:[{ metric:"connected_day",period:date(start) }],
  },"US",header(keys[slot]))).status;
  assert.equal(await post(0,id),204);
  await change({ INGEST:"off" });
  assert.equal(await post(1,secret()),503);
  assert.equal((await send("/v1/delete",{ deletion_secret:proof })).status,204);
  assert.equal(await db.prepare("SELECT COUNT(k) n FROM trial_seats").first("n"),0);
  await change({ INGEST:"on" });
  assert.equal(await post(0,id),403);
  assert.equal(await post(0,secret()),403);
  assert.equal(await post(1,id),403);
  assert.equal(await post(1,secret()),204);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM seen").first("n"),1);
  assert.equal(await db.prepare("SELECT SUM(used) n FROM budget").first("n"),2);
});

test("remote rehearsal needs both credentials for counts and stores no tester country", async t => {
  const { manifest, keys }=fixture(t);
  const token=secret();
  const auth={ "X-GSC-Rehearsal":token };
  const { db, mf, send, change, panel }=await worker(t,manifest,start,{ TEST_REHEARSAL:true, REHEARSAL_KEY:token });
  const post=(headers)=>send("/v1/counts",{
    schema:1,installation_id:secret(),counts:[{metric:"first_seen",period:"2026-W51",origin:"unknown"}],
  },"PE",headers);
  const purge=headers=>mf.dispatchFetch("https://trial.gscmcp.dev/_purge",{method:"POST",headers});
  for (const headers of [{},{"X-GSC-Rehearsal":secret()}]) {
    assert.equal((await post({...headers,...header(keys[0])})).status,403);
    assert.equal((await send("/v1/access",{access_secret:secret()},"PE",headers)).status,403);
    assert.equal((await send("/v1/delete",{deletion_secret:secret()},"PE",headers)).status,403);
    assert.equal((await purge(headers)).status,403);
  }
  assert.equal((await panel()).status,403);
  assert.equal((await post(auth)).status,403);
  assert.equal((await post({...auth,...header(keys[0])})).status,204);
  assert.deepEqual((await db.prepare("SELECT label FROM totals WHERE series='country'").all()).results,[{label:"unknown"}]);
  await change({INGEST:"off",INSTANT:iso(end+90*DAY)});
  assert.equal((await purge(auth)).status,204);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM seen").first("n"),0);
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM trial_seats").first("n"),0);
  await change({REHEARSAL_KEY:""});
  assert.equal((await purge(auth)).status,403);
});

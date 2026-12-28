import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runtime, url, secret, applyDelivery, applyConsent } from "./runtime.mjs";
import { deliveryWarnings, consentWarnings } from "./check-maintenance.mjs";
import "./intake.mjs";

const config = name => JSON.parse(readFileSync(new URL("../wrangler"+name+".jsonc", import.meta.url)));
const production = config(".production");
test("only general profiles discover the public consent migration", () => {
  for (const name of [".pilot",".volunteers",".rehearsal"]) {
    assert.equal(config(name).d1_databases[0].migrations_pattern,"migrations/000[1-3]_*.sql");
  }
  for (const receiver of [production,config("")]) {
    assert.equal(receiver.d1_databases[0].migrations_pattern,undefined);
  }
});

async function fixture(t) {
  const f=await runtime({TEST_CLOSED:true, ...production.vars});
  t.after(()=>f.mf.dispose());
  return f;
}

test("preparation detects an incomplete delivery migration, lost guards and unresolved faults",async t=>{
  const {db}=await fixture(t);
  const inspect=()=>deliveryWarnings(sql=>db.prepare(sql).first());
  await db.prepare("CREATE TABLE d1_migrations(name TEXT)").run();
  await db.prepare("INSERT INTO d1_migrations VALUES('0002_first_country.sql')").run();
  assert.deepEqual(await inspect(),["delivery-migration-incomplete"]);
  await applyDelivery(db);
  assert.deepEqual(await inspect(),["delivery-migration-incomplete"]);
  await db.prepare("INSERT INTO d1_migrations VALUES('0003_delivery.sql')").run();
  assert.deepEqual(await inspect(),[]);
  await db.prepare("INSERT INTO suppressed VALUES(?,'2027-01-01')").bind("v1:"+secret()).run();
  await db.prepare("INSERT INTO audit_fault VALUES(1,'2026-12-20T10:00:00Z')").run();
  await db.prepare("DROP TRIGGER queue_extended_erasure").run();
  assert.deepEqual(await inspect(),["delivery-guards-missing","pending-delivery","panel-audit-fault"]);
  await db.prepare("DROP TABLE pending_erasure").run();
  assert.deepEqual(await inspect(),["delivery-migration-incomplete"]);
});

test("closed to paused cutover preserves erasures and can return to maintenance without opening intake",async t=>{
  const {db,ledger,send,mf,panel,change,audit}=await fixture(t);
  const [daily,probe]=production.triggers.crons;
  const run=async cron=>(await (await mf.getWorker()).scheduled({cron})).outcome;
  const count=async (store,table)=>store.prepare("SELECT count(*) AS n FROM "+table).first("n");
  const key="v1:"+secret();
  await db.prepare("INSERT INTO suppressed VALUES(?,'2027-01-01')").bind(key).run();
  await applyDelivery(db);
  await applyConsent(db);
  assert.equal(await count(db,"pending_erasure"),1);
  assert.equal(await run(daily),"ok");
  assert.equal(await count(ledger,"erasures"),0);
  assert.equal((await send("/v1/delete",{deletion_secret:secret()})).status,403);
  await change({TEST_CLOSED:false});
  assert.equal((await send("/v1/counts",{})).status,503);
  assert.equal((await mf.dispatchFetch(url+"/dashboard")).status,403);
  assert.equal((await panel()).status,200);
  assert.equal(await count(audit,"panel_events"),2);
  assert.equal(await run(probe),"ok");
  assert.equal(await count(db,"pending_erasure"),0);
  assert.equal(await ledger.prepare("SELECT expires FROM erasures WHERE k=?").bind(key).first("expires"),"2027-01-01");
  const request={deletion_secret:secret(),id_version:2};
  assert.equal((await send("/v1/delete",request)).status,204);
  await db.prepare("UPDATE suppressed SET expires='2027-01-07' WHERE k=?").bind(key).run();
  assert.equal(await count(db,"pending_erasure"),1);
  assert.equal(await run(probe),"ok");
  const compare=async()=>{
    const {results:source}=await db.prepare("SELECT k,expires FROM suppressed ORDER BY k").all();
    const {results:mirror}=await ledger.prepare("SELECT k,expires FROM erasures ORDER BY k").all();
    assert.equal(source.length,2);
    assert.ok(source.length===mirror.length && source.every(({k,expires},i)=>
      k===mirror[i].k && expires===mirror[i].expires),"Suppression keys or expiries differ");
    assert.equal(await count(db,"pending_erasure"),0);
  };
  await compare();
  await change({TEST_CLOSED:true});
  assert.equal((await panel()).status,403);
  assert.equal((await send("/v1/delete",request)).status,403);
  assert.equal((await send("/v1/counts",{})).status,403);
  assert.equal(await run(daily),"ok");
  await compare();
  assert.equal(await count(db,"seen"),0);
  assert.equal(await count(audit,"panel_events"),2);
});

test("the closed production receiver has independent databases and no route or public preview", () => {
  assert.equal(production.main,"src/closed.ts");
  assert.equal(production.name,"gsc-telemetry-production");
  assert.deepEqual(production.routes,[]);
  for (const option of ["workers_dev","preview_urls","send_metrics","logpush"]) assert.equal(production[option],false);
  assert.equal(production.observability.enabled,false);
  assert.equal(production.observability.logs.enabled,false);
  assert.equal(production.observability.traces.enabled,false);
  assert.deepEqual(production.vars,{INGEST:"off",DAILY_LIMIT:"0",VERSIONS:"1.4.0"});
  assert.deepEqual(production.secrets.required,["KEYRING"]);
  assert.deepEqual(production.triggers.crons,["5 0 * * *","*/15 * * * *"]);
  const dbs=production.d1_databases;
  assert.deepEqual(dbs.map(db=>[db.binding,db.migrations_dir,db.remote]),
    [["DB","migrations",false],["PANEL_AUDIT","panel-migrations",false],
      ["ERASURE_LEDGER","ledger-migrations",false]]);
  assert.equal(new Set(dbs.map(db=>db.database_id)).size,3);
  assert.equal(new Set(dbs.map(db=>db.database_name)).size,3);
  assert.equal(production.r2_buckets,undefined);
  for(const suffix of ["",".pilot",".volunteers",".rehearsal"]) {
    const other=config(suffix);
    assert.equal(other.r2_buckets,undefined);
    for(const db of dbs) {
      assert.ok(!other.d1_databases.some(x=>x.database_id===db.database_id || x.database_name===db.database_name));
    }
    assert.notEqual(production.ratelimits[0].namespace_id,other.ratelimits[0].namespace_id);
  }
});

test("no operator, client or synthetic credential can submit data to the closed entrypoint",async t=>{
  const {mf,db,send,panel,change,audit,ledger}=await fixture(t);
  for(const settings of [production.vars,{INGEST:"on",DAILY_LIMIT:"1000"}]) {
    await change(settings);
    for (const [path,payload] of [
      ["/v1/counts",{schema:1,installation_id:secret(),counts:[{metric:"connected_day",period:"2026-12-20"}]}],
      ["/v1/delete",{deletion_secret:secret()}], ["/v1/access",{access_secret:secret()}], ["/_purge",{}],
    ]) {
      const res=await send(path,payload,"PE",{"X-GSC-Pilot":secret(),"X-GSC-Rehearsal":secret()});
      assert.equal(res.status,403);
      assert.equal(await res.text(),"");
      assert.match(res.headers.get("cache-control"),/no-store/);
      assert.equal((await send(path,payload)).status,403);
    }
    assert.equal((await mf.dispatchFetch(url+"/dashboard")).status,403);
    assert.equal((await panel()).status,403);
  }
  for(const table of ["seen","budget","totals","suppressed","coverage","npm_windows"]) {
    assert.equal(await db.prepare("SELECT count(*) n FROM "+table).first("n"),0);
  }
  assert.equal(await audit.prepare("SELECT count(*) n FROM panel_events").first("n"),0);
  assert.equal(await ledger.prepare("SELECT count(*) n FROM erasures").first("n"),0);
});

test("closed maintenance purges expired data, keeps current data and records only its latest status",async t=>{
  const {mf,db,audit}=await fixture(t);
  const worker=await mf.getWorker();
  // Runtime clock is 2026-12-20 UTC. Exercise both cutoffs and today's flags.
  await db.prepare("INSERT INTO coverage VALUES('2026-10-17',0),('2026-10-18',1),('2026-12-20',0)").run();
  await db.prepare("INSERT INTO budget VALUES('2026-12-18',9),('2026-12-19',8),('2026-12-20',7)").run();
  await worker.scheduled({cron:production.triggers.crons[0]});
  await worker.scheduled({cron:production.triggers.crons[0]});
  assert.deepEqual((await db.prepare("SELECT * FROM coverage ORDER BY day").all()).results,
    [{day:"2026-10-18",verified:1},{day:"2026-12-20",verified:0}]);
  assert.deepEqual((await db.prepare("SELECT * FROM budget ORDER BY day").all()).results,
    [{day:"2026-12-19",used:8},{day:"2026-12-20",used:7}]);
  const rows=(await audit.prepare("SELECT * FROM retention_status").all()).results;
  assert.equal(rows.length,1);
  assert.equal(rows[0].last_failure,null);
  assert.ok(Date.parse(rows[0].last_success)>0);
  assert.equal(await db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='retention_status'").first("n"),0);
});

test("a broken purge fails the job, preserves the prior success and never writes to the panel log",async t=>{
  const {mf,db,audit}=await fixture(t);
  const worker=await mf.getWorker();
  await worker.scheduled({cron:production.triggers.crons[0]});
  const last=await audit.prepare("SELECT last_success FROM retention_status").first("last_success");
  await db.prepare("DROP TABLE coverage").run();
  assert.equal((await worker.scheduled({cron:production.triggers.crons[0]})).outcome,"exception");
  const row=await audit.prepare("SELECT * FROM retention_status").first();
  assert.equal(row.last_success,last);
  assert.ok(Date.parse(row.last_failure)>=Date.parse(last));
  assert.equal(await audit.prepare("SELECT count(*) n FROM panel_events").first("n"),0);
});

test("misconfiguration and an unavailable status table fail the job without blocking expiry",async t=>{
  const {mf,db,audit,change}=await fixture(t);
  const key="v1:"+secret();
  for(const settings of [{INGEST:"on"},{DAILY_LIMIT:"1000"},{KEYRING:""}]) {
    await change({...production.vars,KEYRING:key,...settings});
    await db.prepare("INSERT INTO budget VALUES('2026-09-21',1)").run();
    const worker=await mf.getWorker();
    assert.equal((await worker.scheduled({cron:production.triggers.crons[0]})).outcome,"exception");
    assert.equal(await db.prepare("SELECT count(*) n FROM budget").first("n"),0);
    const row=await audit.prepare("SELECT * FROM retention_status").first();
    assert.equal(row.last_success,null);
    assert.ok(Date.parse(row.last_failure)>0);
  }
  await change({...production.vars,KEYRING:key});
  await audit.prepare("DROP TABLE retention_status").run();
  await db.prepare("INSERT INTO budget VALUES('2026-09-21',1)").run();
  const worker=await mf.getWorker();
  assert.equal((await worker.scheduled({cron:production.triggers.crons[0]})).outcome,"exception");
  assert.equal(await db.prepare("SELECT count(*) n FROM budget").first("n"),0);
  assert.equal(await audit.prepare("SELECT count(*) n FROM panel_events").first("n"),0);
});

test("the closed monitor detects missing jobs, failed or stale maintenance and unexpected data",async () => {
  const {checkMaintenance}=await import("../src/health.ts");
  const now=Date.parse("2026-12-20T10:00:00Z");
  const ok={last_success:"2026-12-20T00:05:00Z",last_failure:null,views:0,
    guards:3,unattributed:0,failures:0,incomplete:0};
  const empty={marks:0,suppressed:0,totals:0,coverage:0,budget:0,snapshots:0,first_country:1,
    erasures:0,expiry_index:1};
  assert.deepEqual(checkMaintenance(ok,empty,now),[]);
  assert.deepEqual(checkMaintenance({...ok,last_success:null},empty,now),["no-success"]);
  assert.deepEqual(checkMaintenance({...ok,last_failure:"2026-12-19T00:05:00Z"},empty,now),[]);
  assert.deepEqual(checkMaintenance({...ok,last_failure:ok.last_success},empty,now),["purge-failed"]);
  assert.deepEqual(checkMaintenance(ok,empty,now+86400000),["stale-or-future"]);
  assert.deepEqual(checkMaintenance(ok,empty,now-86400000),["stale-or-future"]);
  assert.deepEqual(checkMaintenance({...ok,views:1},{...empty,marks:1},now),["unexpected-panel-activity","unexpected-data"]);
  assert.deepEqual(checkMaintenance(ok,{...empty,first_country:0},now),["country-migration-missing"]);
  assert.deepEqual(checkMaintenance(ok,{...empty,erasures:1},now),["unexpected-erasures"]);
  assert.deepEqual(checkMaintenance(ok,{...empty,expiry_index:0},now),["ledger-index-missing"]);
  assert.ok(checkMaintenance(null,null,now).length>0);
});

test("the maintenance query detects failed and unpaired audit writes and missing controls",async t=>{
  const {audit}=await fixture(t);
  const {auditQuery,auditWarnings}=await import("../src/health.ts");
  const warnings=async()=>auditWarnings(await audit.prepare(auditQuery).first());
  assert.deepEqual(await warnings(),[]);
  const append=result=>audit.prepare(`INSERT INTO panel_events VALUES(
    '00000000-0000-4000-8000-000000000001','2001-01-01T00:00:00.000Z',
    'owner','dashboard.read',?,'00000000000000000000000000000001')`).bind(result).run();
  await append("authorized");
  assert.deepEqual(await warnings(),["audit-incomplete"]);
  await append("failed");
  assert.deepEqual(await warnings(),["audit-read-failed"]);
  await audit.prepare("DROP TRIGGER panel_no_delete").run();
  assert.deepEqual(await warnings(),["audit-guards-missing","audit-read-failed"]);
});

test("the independent cron flags missing retention, data, unpaired reads and broken guards without writing",async t=>{
  const {mf,db,audit}=await fixture(t);
  const worker=await mf.getWorker();
  const [daily,probe]=production.triggers.crons;
  const inspect=async(cron=probe)=>(await worker.scheduled({cron})).outcome;
  const status=()=>audit.prepare("SELECT * FROM retention_status").first();
  await db.prepare("CREATE TABLE d1_migrations(name TEXT)").run();
  await db.prepare("INSERT INTO d1_migrations VALUES('0002_first_country.sql')").run();
  assert.equal(await inspect(),"exception");
  assert.equal(await inspect("other"),"exception");
  assert.equal(await status(),null);
  assert.equal(await inspect(daily),"ok");
  const before=await status();
  assert.equal(await inspect(),"ok");
  await db.prepare("INSERT INTO coverage VALUES('2000-01-01',0)").run();
  assert.equal(await inspect(),"exception");
  assert.equal(await db.prepare("SELECT count(*) n FROM coverage").first("n"),1);
  assert.deepEqual(await status(),before);
  assert.equal(await inspect(daily),"ok");
  assert.equal(await inspect(),"ok");
  await audit.prepare(`INSERT INTO panel_events VALUES(
    '00000000-0000-4000-8000-000000000001','2001-01-01T00:00:00.000Z',
    'owner','dashboard.read','authorized','00000000000000000000000000000001')`).run();
  assert.equal(await inspect(),"exception");
  assert.deepEqual(await status(),before);
  assert.equal(await audit.prepare("SELECT incomplete FROM panel_audit_health").first("incomplete"),1);
});

test("a failed read-only cron never overwrites the two retention timestamps",async t=>{
  const {mf,db,audit}=await fixture(t);
  const worker=await mf.getWorker();
  const [daily,cron]=production.triggers.crons;
  await db.prepare("CREATE TABLE d1_migrations(name TEXT)").run();
  await db.prepare("INSERT INTO d1_migrations VALUES('0002_first_country.sql')").run();
  await worker.scheduled({cron:daily});
  const status=()=>audit.prepare("SELECT * FROM retention_status").first();
  const before=await status();
  await audit.prepare("DROP TRIGGER panel_no_delete").run();
  assert.equal((await worker.scheduled({cron})).outcome,"exception");
  await audit.prepare("DROP VIEW panel_audit_health").run();
  assert.equal((await worker.scheduled({cron})).outcome,"exception");
  assert.deepEqual(await status(),before);
});

test("the probe reads the separate ledger without altering it or importing a restored marker",async t=>{
  const {mf,db,ledger}=await fixture(t);
  const worker=await mf.getWorker();
  const [daily,probe]=production.triggers.crons;
  const inspect=async cron=>(await worker.scheduled({cron})).outcome;
  await db.prepare("CREATE TABLE d1_migrations(name TEXT)").run();
  await db.prepare("INSERT INTO d1_migrations VALUES('0002_first_country.sql')").run();
  assert.equal(await inspect(daily),"ok");
  assert.equal(await inspect(probe),"ok");
  await ledger.prepare("INSERT INTO erasures VALUES(?,'2026-12-20'),(?,'2026-12-21')")
    .bind("v1:"+secret(),"v2:"+secret()).run();
  const records=async()=> (await ledger.prepare("SELECT expires FROM erasures ORDER BY expires").all()).results;
  assert.equal(await inspect(probe),"exception");
  assert.deepEqual(await records(),[{expires:"2026-12-20"},{expires:"2026-12-21"}]);
  await db.prepare("INSERT INTO suppressed VALUES(?,'2026-12-30')").bind("v1:"+secret()).run();
  assert.equal(await inspect(daily),"ok");
  assert.deepEqual(await records(),[{expires:"2026-12-21"}]);
  await ledger.prepare("DELETE FROM erasures").run();
  await db.prepare("DELETE FROM suppressed").run();
  assert.equal(await inspect(probe),"ok");
  await ledger.prepare("DROP INDEX erasure_expiry").run();
  assert.equal(await inspect(probe),"exception");
});

test("expiry in one store survives an outage of the other and signals a failed job",async t=>{
  for (const failed of ["DB","ERASURE_LEDGER"]) {
    const {mf,db,ledger,audit}=await fixture(t);
    const worker=await mf.getWorker();
    await db.prepare("INSERT INTO budget VALUES('2000-01-01',1)").run();
    await ledger.prepare("INSERT INTO erasures VALUES(?,'2000-01-01')").bind("v1:"+secret()).run();
    if (failed==="DB") await db.prepare("DROP TABLE coverage").run();
    else await ledger.prepare("DROP TABLE erasures").run();
    assert.equal((await worker.scheduled({cron:production.triggers.crons[0]})).outcome,"exception");
    if (failed==="DB") assert.equal(await ledger.prepare("SELECT count(*) n FROM erasures").first("n"),0);
    else assert.equal(await db.prepare("SELECT count(*) n FROM budget").first("n"),0);
    const row=await audit.prepare("SELECT * FROM retention_status").first();
    assert.equal(row.last_success,null);
    assert.ok(Date.parse(row.last_failure)>0);
  }
});

test("preparation requires consent and retraction triggers on an empty migrated store",async t=>{
  const {db}=await fixture(t);
  const check=()=>consentWarnings(sql=>db.prepare(sql).first());
  await db.prepare("CREATE TABLE d1_migrations(name TEXT)").run();
  await applyDelivery(db);
  assert.deepEqual(await check(),["consent-migration-incomplete"]);
  await applyConsent(db);
  await db.prepare("INSERT INTO d1_migrations VALUES('0004_consent.sql')").run();
  assert.deepEqual(await check(),[]);
  await db.prepare("INSERT INTO first_groups VALUES('test','PE','unknown')").run();
  assert.deepEqual(await check(),["unexpected-consent-data"]);
  await db.prepare("DROP TRIGGER retract_first").run();
  assert.deepEqual(await check(),["consent-migration-incomplete"]);
});

test("the consent migration refuses unassignable legacy totals without modifying them",async t=>{
  const {db}=await fixture(t);
  await applyDelivery(db);
  await db.prepare("INSERT INTO totals VALUES('first_seen','2026-W51','country','PE',2,'2026-12-20')").run();
  await assert.rejects(applyConsent(db));
  assert.equal(await db.prepare("SELECT n FROM totals").first("n"),2);
  assert.equal(await db.prepare("SELECT count(*) FROM sqlite_master WHERE name='consents'").first("count(*)"),0);
});

// Manual, synthetic only. Never accept an existing database, dump, ID or bookmark.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.argv.length!==3 || process.argv[2]!=="--remote-synthetic") {
  console.error("This drill creates, restores and removes disposable EU D1 databases. Pass --remote-synthetic explicitly.");
  process.exit(2);
}
const root=fileURLToPath(new URL("../",import.meta.url));
const source=name=>readFileSync(join(root,name),"utf8");
const {account_id,compatibility_date}=JSON.parse(source("wrangler.production.jsonc"));
assert.match(account_id,/^[0-9a-f]{32}$/);
if (process.env.CLOUDFLARE_ACCOUNT_ID) assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID,account_id);
const dir=mkdtempSync(join(tmpdir(),"gsc-drill-"));
const config=join(dir,"wrangler.json");
const prefix="gsc-drill-"+randomUUID().slice(0,12);
const databases=[];
function save() {
  writeFileSync(config,JSON.stringify({name:prefix,account_id,compatibility_date,d1_databases:databases}),{mode:0o600});
}
function cli(...args) {
  const json=args.includes("--json");
  let result;
  try {
    result=execFileSync(process.execPath,["node_modules/wrangler/bin/wrangler.js","d1",...args,"--config",config],{
      cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:90_000,
      env:{...process.env,CI:"true",WRANGLER_SEND_METRICS:"false"},
    });
  } catch {
    throw Error("Wrangler D1 failed during "+args[0]+". Check the disposable resources for "+prefix+".");
  }
  if(json) return JSON.parse(result);
}
const list=()=>cli("list","--json");
function query(binding,sql) {
  assert.ok(databases.some(d=>d.binding===binding));
  const rows=cli("execute",binding,"--remote","--json","--command",sql);
  assert.ok(rows.length && rows.every(r=>r.success));
  return rows.at(-1).results;
}
function checkIdentity(db,inventory) {
  const match=inventory.find(x=>x.uuid===db.database_id);
  assert.ok(match && match.name===db.database_name && match.name===prefix+"-"+db.binding.toLowerCase());
}
function trace(step) { console.log(new Date().toISOString(),prefix,step); }

save();
try {
  const baseline=list();
  for(const binding of ["SNAPSHOT","LEDGER","ARCHIVE"]) {
    const name=prefix+"-"+binding.toLowerCase();
    assert.ok(!baseline.some(x=>x.name===name));
    trace("Creating "+name);
    cli("create",name,"--jurisdiction=eu","--update-config=false");
    const fresh=list().find(x=>x.name===name);
    assert.ok(fresh?.uuid && !baseline.some(x=>x.uuid===fresh.uuid));
    const db={binding,database_name:name,database_id:fresh.uuid};
    databases.push(db);
    if(binding!=="LEDGER") db.migrations_dir=join(root,binding==="SNAPSHOT"?"migrations":"panel-migrations");
    save();
    assert.equal(fresh.jurisdiction,"eu");
    if(db.migrations_dir) cli("migrations","apply",binding,"--remote");
  }

  const archive=sql=>query("ARCHIVE",sql);
  const snapshot=sql=>query("SNAPSHOT",sql);
  const ledger=sql=>query("LEDGER",sql);
  const view=randomUUID();
  const append=event=>"INSERT INTO panel_events VALUES('"+view+"','2001-01-01T00:00:00.000Z','owner','dashboard.read','"+event+"','00000000000000000000000000000001');";
  const health="SELECT * FROM panel_audit_health";
  assert.equal(archive(append("authorized")+health)[0].incomplete,1);
  assert.deepEqual(archive(append("rendered")+health),[{events:2,unattributed:0,failures:0,incomplete:0}]);
  trace("Audit detected a missing close and verified its completion");

  const counts="SELECT k FROM seen ORDER BY k";
  const initial=snapshot(`
    INSERT INTO intake VALUES('v1:remove','first_seen','2026-W51','',date('now'),'unknown','PE');
    INSERT INTO intake VALUES('v1:keep','active_week','2026-W51','',date('now'),'','ES');
    INSERT INTO coverage VALUES(date('now'),1);
    INSERT INTO seen VALUES('v1:expired','connected_day','2001-01-01','','2001-01-01',0);
    `+counts);
  assert.deepEqual(initial,[{k:"v1:expired"},{k:"v1:keep"},{k:"v1:remove"}]);
  assert.deepEqual(snapshot("SELECT metric,label FROM totals WHERE series='country'"),[{metric:"first_seen",label:"PE"}]);
  const {bookmark}=cli("time-travel","info","SNAPSHOT","--json");
  assert.ok(typeof bookmark==="string" && bookmark.length>0);
  const readLedger="SELECT k,expires FROM suppressed ORDER BY k";
  const ledgerRows=ledger(`CREATE TABLE suppressed(k TEXT PRIMARY KEY,expires TEXT);
    INSERT INTO suppressed VALUES('v1:remove',date('now','+90 days')),('v2:remove',date('now','+90 days'));
    `+readLedger);
  assert.deepEqual(ledgerRows.map(r=>r.k),["v1:remove","v2:remove"]);
  for(const row of ledgerRows) assert.match(row.expires,/^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(snapshot("DELETE FROM seen WHERE k='v1:remove';"+counts),initial.slice(0,2));
  checkIdentity(databases[0],list());
  trace("Restoring the quarantined database to the pre-deletion bookmark");
  const restored=cli("time-travel","restore","SNAPSHOT","--bookmark",bookmark,"--json");
  assert.ok(restored.previous_bookmark);
  assert.deepEqual(snapshot(counts),initial);
  assert.deepEqual(ledger(readLedger),ledgerRows);
  const apply=ledgerRows.map(({k,expires})=>
    "INSERT INTO suppressed VALUES('"+k+"','"+expires+"') ON CONFLICT(k) DO UPDATE SET expires=max(expires,excluded.expires);"
  ).join("\n");
  const reconcile=source("recovery/reconcile.sql").replace(/^--.*$/gm,"");
  for(let i=0;i<2;i++) {
    assert.deepEqual(snapshot(apply+reconcile+"DELETE FROM seen WHERE day<=date('now','-90 days');"+counts),[{k:"v1:keep"}]);
  }
  assert.deepEqual(snapshot("SELECT verified FROM coverage"),[{verified:0}]);
  assert.deepEqual(snapshot(readLedger),ledgerRows);
  assert.deepEqual(snapshot("PRAGMA quick_check"),[{quick_check:"ok"}]);
  assert.equal(archive(health)[0].events,2);
  trace("Integrity OK. Only the unrelated mark remains. Both key versions suppressed");
  assert.deepEqual(snapshot(source("recovery/discard.sql").replace(/^--.*$/gm,"")+counts),[]);
  assert.deepEqual(snapshot(readLedger),ledgerRows);
  trace("Incomplete history fallback verified");
} finally {
  const failures=[];
  for(const db of databases) {
    try {
      checkIdentity(db,list());
      cli("delete",db.binding,"--skip-confirmation");
    } catch { failures.push(db.database_name); }
  }
  if(!failures.length && databases.length) {
    const remaining=list().filter(row=>row.name.startsWith(prefix+"-"));
    failures.push(...remaining.map(row=>row.name));
  }
  unlinkSync(config);
  // Wrangler may have created its own diagnostic subdirectory.
  try { rmdirSync(dir); } catch (e) { if(e.code!=="ENOTEMPTY") throw e; }
  if (failures.length) throw Error("Verify cleanup of "+failures.join(", "));
  trace("Temporary D1 cleanup verified");
}

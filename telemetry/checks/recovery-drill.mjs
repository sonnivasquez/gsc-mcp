// Manual, synthetic only. Never accept an existing database, dump, ID or bookmark.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { panelQuery, snapshot as exportPanel, verify } from "./archive.mjs";

if (process.argv.length!==3 || process.argv[2]!=="--remote-synthetic") {
  console.error("This drill creates, restores and removes disposable EU D1 databases. Pass --remote-synthetic explicitly.");
  process.exit(2);
}
const root=fileURLToPath(new URL("../",import.meta.url));
const source=name=>readFileSync(join(root,name),"utf8");
const {account_id,compatibility_date}=JSON.parse(source("wrangler.production.jsonc"));
assert.match(account_id,/^[0-9a-f]{32}$/);
if (process.env.CLOUDFLARE_ACCOUNT_ID) assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID,account_id);

// Generate tombstones through the actual general receiver, isolated in memory.
// Only two synthetic derived keys leave this process. Never use an MCP profile.
const {runtime, secret} = await import("./runtime.mjs");
const local = await runtime({KEYRING:"v2:"+secret()+",v1:"+secret()});
let keys;
try {
  const response = await local.send("/v1/delete",{deletion_secret:secret(),id_version:2});
  assert.equal(response.status,204);
  keys = (await local.ledger.prepare("SELECT k FROM erasures ORDER BY k").all()).results.map(r=>r.k);
  assert.equal(keys.length,2);
  assert.match(keys[0],/^v1:[a-f0-9]{64}$/);
  assert.match(keys[1],/^v2:[a-f0-9]{64}$/);
} finally { await local.mf.dispose(); }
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
    db.migrations_dir=join(root,{SNAPSHOT:"migrations",LEDGER:"ledger-migrations",ARCHIVE:"panel-migrations"}[binding]);
    save();
    assert.equal(fresh.jurisdiction,"eu");
    cli("migrations","apply",binding,"--remote");
  }

  const archive=sql=>query("ARCHIVE",sql);
  const snapshot=sql=>query("SNAPSHOT",sql);
  const ledger=sql=>query("LEDGER",sql);
  const view=randomUUID();
  const append=event=>"INSERT INTO panel_events VALUES('"+view+"','2001-01-01T00:00:00.000Z','owner','dashboard.read','"+event+"','00000000000000000000000000000001');";
  const health="SELECT * FROM panel_audit_health";
  assert.equal(archive(append("authorized")+health)[0].incomplete,1);
  mkdirSync(join(root,".local"),{recursive:true,mode:0o700});
  const start=join(root,".local",prefix+"-start.json");
  const prior={file:start,...exportPanel(archive(panelQuery),start)};
  assert.equal(prior.incomplete,1);
  assert.deepEqual(archive(append("rendered")+health),[{events:2,unattributed:0,failures:0,incomplete:0}]);
  const file=join(root,".local",prefix+"-complete.json");
  const completed=exportPanel(archive(panelQuery),file,prior);
  assert.equal(completed.incomplete,0);
  trace("Verified off-provider synthetic copies "+prior.digest+" "+completed.digest);
  trace("Audit detected a missing close and verified its completion");

  const counts="SELECT k FROM seen ORDER BY k";
  const initial=snapshot(`
    INSERT INTO intake VALUES('${keys[0]}','first_seen','2026-W51','',date('now'),'unknown','PE',6,'es','opt_in',date('now'),date('now'));
    INSERT INTO intake VALUES('v1:keep','active_week','2026-W51','',date('now'),'','',6,'en','opt_in',date('now'),date('now'));
    INSERT INTO coverage VALUES(date('now'),1);
    INSERT INTO intake VALUES('v1:expired','connected_day','2001-01-01','','2001-01-01','','',6,'en','opt_in','2001-01-01','2001-01-01');
    `+counts);
  assert.deepEqual(initial.map(row=>row.k).sort(),["v1:expired","v1:keep",keys[0]].sort());
  assert.deepEqual(snapshot("SELECT metric,label FROM totals WHERE series='country'"),[{metric:"first_seen",label:"PE"}]);
  const {bookmark}=cli("time-travel","info","SNAPSHOT","--json");
  assert.ok(typeof bookmark==="string" && bookmark.length>0);
  const readLedger="SELECT k,expires FROM erasures ORDER BY k";
  const readSource="SELECT k,expires FROM suppressed ORDER BY k";
  const queued="SELECT k,expires FROM pending_erasure JOIN suppressed USING(k) ORDER BY k";
  const staged=snapshot(`INSERT INTO suppressed VALUES('${keys[0]}',date('now','+90 days')),
    ('${keys[1]}',date('now','+90 days')); DELETE FROM seen WHERE k='${keys[0]}';`+queued);
  assert.deepEqual(staged.map(r=>r.k),keys);
  for(const row of staged) assert.match(row.expires,/^\d{4}-\d{2}-\d{2}$/);
  const ledgerRows=ledger(staged.map(({k,expires})=>
    `INSERT INTO erasures VALUES('${k}','${expires}') ON CONFLICT(k) DO UPDATE SET expires=max(expires,excluded.expires);`
  ).join("\n")+readLedger);
  assert.deepEqual(ledgerRows,staged);
  assert.deepEqual(snapshot("DELETE FROM pending_erasure;"+counts),initial.filter(r=>r.k!==keys[0]));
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
  assert.deepEqual(snapshot("SELECT k FROM consents"),[{k:"v1:keep"}]);
  assert.deepEqual(snapshot("SELECT k FROM first_groups"),[]);
  assert.deepEqual(snapshot("SELECT metric,n FROM totals"),[{metric:"active_week",n:1}]);
  assert.deepEqual(snapshot("SELECT verified FROM coverage"),[{verified:0}]);
  assert.deepEqual(snapshot(readSource),ledgerRows);
  assert.deepEqual(snapshot(queued),ledgerRows);
  assert.deepEqual(ledger(readLedger),ledgerRows);
  assert.deepEqual(snapshot("DELETE FROM pending_erasure;"+queued),[]);
  assert.deepEqual(snapshot("PRAGMA quick_check"),[{quick_check:"ok"}]);
  assert.equal(archive(health)[0].events,2);
  assert.deepEqual(verify(file,completed.digest).events,archive(panelQuery));
  trace("Integrity OK. Only the unrelated mark remains. Both key versions suppressed");
  assert.deepEqual(snapshot(source("recovery/discard.sql").replace(/^--.*$/gm,"")+counts),[]);
  assert.deepEqual(snapshot(readSource),ledgerRows);
  assert.deepEqual(snapshot("SELECT k FROM consents"),[]);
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

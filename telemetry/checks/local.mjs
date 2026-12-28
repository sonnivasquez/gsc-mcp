import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { runtime, day, url, secret, derive, choice, applyStatistics } from "./runtime.mjs";
import { createHash } from "node:crypto";
const digest = (prefix, value) => createHash("sha256").update("gsc-mcp/"+prefix+"\0")
  .update(Buffer.from(value,"hex")).digest("hex");
const accessKey = key => digest("access/v1",key);
const publicId = key => digest("installation/v2",accessKey(key));
const week = "2026-W51";
const first = { metric:"first_seen", period:week, origin:"new" };
const connected = { metric:"connected_day", period:day };
const active = { metric:"active_week", period:week };
const daily = { metric:"active_day", period:day };
const monthly = { metric:"active_month", period:"2026-12" };
const client = { metric:"active_client_week", period:week, client:"codex" };
const version = { metric:"active_version_week", period:week, version:"1.4.0" };
const activation = { metric:"activated_7d", period:week };
const packet = (id, counts) => ({ schema:2, consent:choice, installation_id:id, counts });
const query = async (db,sql) => (await db.prepare(sql).all()).results;
const sum = async (db,table) => (await db.prepare("SELECT count(*) n FROM "+table).first()).n;
async function setup(t,...args) {
  const f = await runtime(...args);
  t.after(()=>f.mf.dispose());
  return f;
}

test("the separate pilot requires a private harness and never reads the tester country", async t=>{
  const key=secret();
  const {db,send,panel}=await setup(t,{TEST_PILOT:true,PILOT_TOKEN:key});
  const proof=secret(), id=publicId(proof);
  const batch={schema:1,installation_id:id,counts:[first,connected,active]};
  for (const headers of [{},{"X-GSC-Pilot":secret()}]) {
    assert.equal((await send("/v1/counts",batch,"PE",headers)).status,403);
    assert.equal((await send("/v1/access",{access_secret:secret()},"PE",headers)).status,403);
    assert.equal((await send("/v1/delete",{deletion_secret:secret()},"PE",headers)).status,403);
  }
  assert.equal((await panel()).status,403);
  assert.equal(await sum(db,"seen"),0);
  assert.equal((await send("/v1/counts",batch,"PE",{"X-GSC-Pilot":key})).status,204);
  const read=await send("/v1/access",{access_secret:accessKey(proof)},"PE",{"X-GSC-Pilot":key});
  assert.equal(read.status,200);
  assert.equal((await read.json()).records.length,3);
  assert.deepEqual(await query(db,"SELECT DISTINCT label FROM totals WHERE series='country'"),[{label:"unknown"}]);
});

test("access only reads the proved directory, survives rotation and cannot erase or re-enable it", async t=>{
  const old=secret(), proof=secret(), readKey=accessKey(proof), id=publicId(proof);
  const {db,send,change,mf}=await setup(t,{KEYRING:"v1:"+old});
  const read=key=>send("/v1/access",{access_secret:key});
  assert.equal((await send("/v1/counts",packet(id,[connected,client]))).status,204);
  assert.equal((await send("/v1/counts",packet(publicId(secret()),[active]))).status,204);
  await change({KEYRING:"v2:"+secret()+",v1:"+old,INGEST:"off"});
  for (const key of [id,secret(),proof]) assert.deepEqual(await (await read(key)).json(),{records:[]});
  for (const value of [{installation_id:id},{deletion_secret:proof},{access_secret:"bad"},
      {access_secret:readKey,installation_id:id},null]) {
    assert.equal((await send("/v1/access",value)).status,400);
  }
  assert.equal((await mf.dispatchFetch(url+"/v1/access")).status,405);
  assert.equal((await send("/v1/access?key=private",{})).status,400);
  const response=await read(readKey);
  assert.equal(response.status,200);
  assert.match(response.headers.get("Cache-Control"),/no-store/);
  assert.equal(response.headers.get("x-test-rows").split(",")[1],"0");
  const rows=await response.json();
  assert.deepEqual(rows,{consent:{...choice,received_day:day},records:[
    {day,metric:client.metric,period:week,dimension:"codex",eligible:0},
    {day,metric:connected.metric,period:day,dimension:"",eligible:0},
  ]});
  assert.equal((await send("/v1/delete",{access_secret:readKey})).status,400);
  for (const deletion_secret of [id,readKey]) {
    await send("/v1/delete",{deletion_secret,id_version:2});
    assert.deepEqual(await (await read(readKey)).json(),rows);
  }
  assert.equal((await send("/v1/delete",{deletion_secret:proof,id_version:2})).status,204);
  assert.deepEqual(await (await read(readKey)).json(),{records:[]});
  assert.equal(await sum(db,"seen"),1);
});

test("private access excludes expired rows before purge and never returns a partial report",async t=>{
  const proof=secret();
  const {db,send}=await setup(t);
  const read=()=>send("/v1/access",{access_secret:accessKey(proof)});
  await send("/v1/counts",packet(publicId(proof),[connected]));
  await db.prepare("UPDATE seen SET day=date(?,'-90 days')").bind(day).run();
  assert.deepEqual(await (await read()).json(),{records:[]});
  await db.prepare(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<1025)
    INSERT INTO seen(k,metric,period,dimension,day)
    SELECT k,'active_version_week',?,'1.0.'||n,? FROM seen,seq`).bind(week,day).run();
  const tooMany=await read();
  assert.equal(tooMany.status,413);
  assert.equal(await tooMany.text(),"");
});

test("concurrent duplicates, two clients, one active installation, one country on first observation", async t => {
  const {db,send} = await setup(t);
  const a = secret(), b = secret();
  const batch = packet(a,[activation,first,connected,active,daily,monthly,client,version]);
  const many = await Promise.all(["PE","CL","US","PE"].map(code=>send("/v1/counts",batch,code)));
  for(const response of many) {
    assert.equal(response.status,204);
    assert.equal(await response.text(),"");
  }
  t.diagnostic("Concurrent batches, D1 rows read/written: "+many.map(r=>r.headers.get("x-test-rows")).join(" / "));
  await send("/v1/counts",packet(a,[active,{...client,client:"cursor"}]),"ES");
  await send("/v1/counts",packet(b,[connected]));
  assert.equal(await sum(db,"seen"),10);
  const geo = await query(db,"SELECT * FROM totals WHERE series='country'");
  assert.equal(geo.length,1);
  assert.equal(geo[0].metric,"first_seen");
  assert.ok(["PE","CL","US"].includes(geo[0].label));
  const totals = await query(db,"SELECT * FROM totals WHERE series='base'");
  assert.equal(totals.filter(r=>r.metric==="active_client_week").length,2);
  assert.equal(totals.find(r=>r.metric==="connected_day").n,2);
  assert.equal(totals.find(r=>r.metric==="active_week").n,1);
  assert.equal(totals.find(r=>r.metric==="activated_7d").n,1);
  const marks=JSON.stringify(await query(db,"SELECT * FROM seen"));
  for (const value of [a,b,"PE","ES","CL","US","country","127.0.0.1"]) assert.ok(!marks.includes(value));
});

test("the upgrade removes prior weekly countries without losing activity or first observations",async t=>{
  const {db}=await setup(t,{TEST_OLD_SCHEMA:true});
  const write=metric=>db.prepare("INSERT INTO intake VALUES('fixture',?,?,'',?,'unknown','PE')")
    .bind(metric,week,day).run();
  await write("first_seen");
  await write("active_week");
  const countries="SELECT metric,label,n FROM totals WHERE series='country'";
  assert.equal((await query(db,countries)).length,2);
  await applyStatistics(db,"0002_first_country");
  assert.deepEqual(await query(db,countries),[{metric:"first_seen",label:"PE",n:1}]);
  assert.deepEqual(await query(db,"SELECT n FROM totals WHERE metric='active_week'"),[{n:1}]);
  assert.equal(await sum(db,"seen"),2);
});

test("only a first observation batch reads country, including when combined with activity",async t=>{
  const {send,change}=await setup(t,{TEST_COUNTRY_READS:true});
  const key=secret(), id=publicId(key);
  const check=async (path,body,reads)=>{
    const res=await send(path,body);
    assert.ok(res.ok);
    assert.equal(res.headers.get("x-test-country-reads"),String(reads));
  };
  await check("/v1/counts",packet(id,[first,connected,active]),1);
  await change({CLOCK:"2026-12-21"});
  await check("/v1/counts",packet(id,[{...active,period:"2026-W52"}]),0);
  await check("/v1/access",{access_secret:accessKey(key)},0);
  await check("/v1/delete",{deletion_secret:key,id_version:2},0);
});

test("country ignores supplied headers and cannot change with activity, replay or a new week", async t=>{
  const {db,send,change} = await setup(t);
  for(const country of ["XX","T1",null,"ZZ","NOT_REAL","xx"]) {
    const res=await send("/v1/counts",packet(secret(),[first,active]),country,{"CF-IPCountry":"US"});
    assert.equal(res.status,204);
  }
  const id=secret();
  await send("/v1/counts",packet(id,[first,active]),"PE");
  await send("/v1/counts",packet(id,[first,active]),"ES");
  const rows=await query(db,"SELECT label,n FROM totals WHERE series='country' ORDER BY label");
  assert.deepEqual(rows,[{label:"PE",n:1},{label:"unknown",n:6}]);
  await change({ CLOCK:"2026-12-21" });
  const later=await send("/v1/counts",packet(id,[{...first,period:"2026-W52"},{...active,period:"2026-W52"}]),"ES");
  assert.equal(later.status,204);
  assert.deepEqual(await query(db,"SELECT metric,label FROM totals WHERE series='country' AND period='2026-W52'"),
    []);
  assert.equal((await send("/v1/counts",packet(secret(),[{...active,period:"2026-W52"}]),"CL")).status,204);
  assert.deepEqual(await query(db,"SELECT series,n FROM totals WHERE metric='active_week' AND period='2026-W52'"),[{series:"base",n:2}]);
});

test("reject an invalid batch before storage, including compressed, credentialed, extra and oversized inputs", async t=>{
  const {db,send,mf} = await setup(t);
  const valid=packet(secret(),[connected]);
  for(const body of ["bad", {...valid,country:"PE"}, {...valid,ip:"PRIVATE"}, {...valid,installation_id:"bad"},
    {...valid,counts:[connected,{...active,siteUrl:"PRIVATE"}]}, {...valid,counts:[active,active]},
    {...valid,counts:[{...connected,period:"2026-01-01"}]}, {...valid,counts:[{...version,version:"99.1.1"}]},
    {...valid,counts:[...Array(9).fill(connected)]}]) {
    const r=await send("/v1/counts",body);
    assert.equal(r.status,400);
    assert.equal(await r.text(),"");
  }
  for(const h of [{"content-encoding":"gzip"},{"content-type":"text/plain"},{cookie:"x"},{"authorization":"PRIVATE"}])
    assert.equal((await send("/v1/counts",valid,"PE",h)).status,415);
  assert.equal((await send("/v1/counts","a".repeat(2049))).status,413);
  assert.equal((await send("/v1/counts?x=PRIVATE",valid)).status,400);
  assert.equal((await mf.dispatchFetch(url+"/v1/counts")).status,405);
  assert.equal(await sum(db,"budget"),0);
  assert.equal(await sum(db,"seen"),0);
});

test("a D1 failure rolls back prior marks, totals and budget together", async t=>{
  const {db,send}=await setup(t);
  await db.prepare("CREATE TRIGGER break_test BEFORE INSERT ON totals WHEN NEW.metric='active_week' BEGIN SELECT RAISE(ABORT,'test'); END").run();
  const payload=packet(secret(),[connected,active]);
  assert.equal((await send("/v1/counts",payload)).status,503);
  for(const table of ["totals","seen","budget","consents","first_groups"]) assert.equal(await sum(db,table),0);
  await db.prepare("DROP TRIGGER break_test").run();
  assert.equal((await send("/v1/counts",payload)).status,204);
  assert.equal(await sum(db,"totals"),2);
});

test("only an eligible new cohort can activate and only with first success", async t=>{
  const {db,send}=await setup(t);
  for(const origin of ["unknown","existing","reactivated","new"]) {
    const id=secret();
    await send("/v1/counts",packet(id,[{...first,origin},activation]));
    await send("/v1/counts",packet(id,[daily,activation]));
  }
  assert.deepEqual(await query(db,"SELECT n FROM totals WHERE metric='activated_7d'"),[{n:1}]);
});

test("rotation, proof of deletion, suppression during concurrent replay and offline cutoff", async t=>{
  const old=secret(), current=secret(), proof=secret(), id=derive(proof);
  const {db,send,change}=await setup(t,{KEYRING:"v1:"+old});
  const payload=packet(id,[connected,active]);
  await send("/v1/counts",payload);
  await change({KEYRING:"v2:"+current+",v1:"+old});
  assert.equal((await send("/v1/counts",payload)).status,204);
  assert.equal(await sum(db,"seen"),2);
  const rows=await query(db,"SELECT DISTINCT k FROM seen");
  assert.equal(rows.length,1);
  assert.match(rows[0].k,/^v2:/);
  assert.equal((await send("/v1/delete",{installation_id:id})).status,400);
  await send("/v1/delete",{deletion_secret:id});
  assert.equal(await sum(db,"seen"),2);
  const erase=()=>send("/v1/delete",{deletion_secret:proof});
  const result=await Promise.all([erase(),send("/v1/counts",payload),erase()]);
  for(const r of result) assert.equal(r.status,204);
  await send("/v1/counts",payload);
  assert.equal(await sum(db,"seen"),0);
  assert.equal(await sum(db,"totals"),0);
  assert.deepEqual(await query(db,"SELECT * FROM coverage"),[{day,verified:0}]);
  await change({INGEST:"off"});
  assert.equal((await send("/v1/counts",packet(secret(),[connected]))).status,503);
  assert.equal((await erase()).status,204);
});

test("withdrawal erases all marks without recreating expired coverage", async t=>{
  const {db,send}=await setup(t);
  const proof=secret();
  const id=publicId(proof);
  const consent={...choice,accepted_day:"2026-10-01"};
  assert.equal((await send("/v1/counts",{...packet(id,[active,daily,connected]),consent})).status,204);
  assert.equal(await sum(db,"seen"),3);
  await db.prepare("UPDATE seen SET day='2026-10-17' WHERE metric='active_week'").run();
  await db.prepare("UPDATE seen SET day='2026-10-18' WHERE metric='active_day'").run();
  await db.prepare("INSERT INTO coverage VALUES('2026-10-18',1),('2026-10-19',1)").run();
  for (let attempt=0;attempt<2;attempt++) {
    assert.equal((await send("/v1/delete",{deletion_secret:proof,id_version:2})).status,204);
    for (const table of ["seen","totals","consents"]) assert.equal(await sum(db,table),0);
    assert.deepEqual(await query(db,"SELECT * FROM coverage ORDER BY day"),[
      {day:"2026-10-18",verified:0},{day:"2026-10-19",verified:1},{day,verified:0}
    ]);
    assert.equal(await db.prepare("SELECT used FROM budget WHERE day=?").bind(day).first("used"),3);
  }
});

test("a batch cannot exceed the remaining budget and burst controls run before D1", async t=>{
  const {db,send}=await setup(t,{DAILY_LIMIT:"3"},3);
  const push=()=>send("/v1/counts",packet(secret(),[active,connected]));
  const codes=await Promise.all([push(),push()].map(p=>p.then(r=>r.status)));
  assert.deepEqual(codes.sort(),[204,429]);
  assert.equal(await sum(db,"seen"),2);
  assert.equal((await send("/v1/counts",packet(secret(),[connected]))).status,204);
  const limited=await push();
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get("x-test-rows"),"0,0");
  assert.equal((await db.prepare("SELECT used FROM budget").first()).used,3);
});

test("an over-budget replay cannot write during key rotation and deletion still works", async t => {
  const old = secret(), proof = secret(), deleted = secret();
  const { db, send, change } = await setup(t,{ KEYRING:"v1:"+old, DAILY_LIMIT:"2" });
  const push = key => send("/v1/counts",packet(derive(key),[connected]));
  const erase = key => send("/v1/delete",{deletion_secret:key});
  for (const key of [proof,deleted]) assert.equal((await push(key)).status,204);
  assert.equal((await erase(deleted)).status,204);
  await change({KEYRING:"v2:"+secret()+",v1:"+old});
  for (const key of [proof,deleted]) {
    const denied = await push(key);
    assert.equal(denied.status,429);
    assert.equal(denied.headers.get("x-test-rows").split(",")[1],"0");
  }
  assert.equal(await sum(db,"suppressed"),1);
  assert.equal((await erase(proof)).status,204);
  assert.equal(await sum(db,"seen"),0);
});

test("scheduled maintenance respects 90 UTC days, including after restoration", async t=>{
  const {db,mf}=await setup(t);
  for(const age of [89,90]) {
    await db.prepare("INSERT INTO seen VALUES(?,'active_day','old','',date(?,'-'||?||' days'),0)").bind(secret(),day,age).run();
    await db.prepare("INSERT INTO suppressed VALUES(?,date(?,'+'||?||' days'))").bind("v1:"+secret(),day,90-age).run();
  }
  const worker=await mf.getWorker();
  await worker.scheduled();
  assert.equal(await sum(db,"seen"),1);
  assert.equal(await sum(db,"suppressed"),1);
  await db.prepare("INSERT INTO seen VALUES('old','active_day','old','','2020-01-01',0)").run();
  await worker.scheduled();
  assert.equal(await sum(db,"seen"),1);
});

test("synthetic week reconciles repeated counts, shared directories and idle connections with the panel", async t=>{
  const {db,send,change,panel}=await setup(t);
  async function submit(id, counts, country) {
    assert.equal((await send("/v1/counts",packet(id,counts),country)).status,204);
  }
  for (let i=0;i<25;i++) {
    const id=secret();
    const counts=[{...first,origin:"unknown"},connected];
    if (i<20) counts.push(daily,active,monthly,version,client);
    const country=i<10 ? "PE" : "ES";
    await submit(id,counts,country);
    await submit(id,counts,country);
    if (i<10) await submit(id,[active,{...client,client:"cursor"}],country);
  }
  await change({CLOCK:"2026-12-21"});
  // Simulate 28 verified days including zero-traffic days in this isolated database.
  await db.batch(Array.from({length:28},(_,i)=>db.prepare(
    "INSERT OR REPLACE INTO coverage(day,verified) VALUES(date(?,?),1)").bind(day,"-"+i+" days")));
  const response=await panel();
  assert.equal(response.status,200);
  const html=await response.text();
  for(const [name,n] of [["Observadas",25],["Activas diarias",20],["Activas semanales",20]]) {
    assert.ok(html.includes(`<small>${name}</small><strong>${n}</strong>`),name);
  }
  for(const [name,n] of [["Codex",20],["Cursor",10],["v1.4.0",20],["Perú",10],["España",15]]) {
    assert.ok(html.includes(`<span>${name}</span><b>${n}</b>`),name);
  }
  assert.doesNotMatch(html,/installation_id|deletion_secret|País de actividad/);
});

test("dashboard needs credentials, verified periods and groups with at least ten installations", async t=>{
  const {sample}=await import("./sample.mjs");
  const {mf,db,panel}=await setup(t);
  for (const headers of [{},{authorization:"Basic abc"},{authorization:"Bearer bad"}]) {
    const res=await mf.dispatchFetch(url+"/dashboard",{headers});
    assert.equal(res.status,403);
    assert.equal(await res.text(),"");
    assert.equal(res.headers.get("x-test-rows"),"0,0");
  }
  assert.equal((await mf.dispatchFetch(url+"/dashboard?range=1")).status,400);
  await sample(db);
  const response=await panel();
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  t.diagnostic("Dashboard D1 rows read/written: "+response.headers.get("x-test-rows"));
  const html=await response.text();
  assert.match(html,/68%/);
  assert.match(html,/Codex/);
  assert.match(html,/Perú/);
  assert.match(html,/1[,.]?537/);
  assert.match(html,/4[,.]?321/);
  assert.doesNotMatch(html,/synthetic-|installation_id|deletion_secret|<script|https?:\/\//);
  await db.prepare("UPDATE totals SET n=9 WHERE label='other'").run();
  await db.prepare("UPDATE coverage SET verified=0 WHERE day='2026-11-30'").run();
  const redacted=await (await panel()).text();
  assert.doesNotMatch(redacted,/Codex|Cursor|68%/);
  assert.match(redacted,/Perú/);
  await db.prepare("DELETE FROM coverage").run();
  const unavailable=await (await panel()).text();
  assert.doesNotMatch(unavailable,/Perú|1[,.]?537|68%/);
  assert.match(unavailable,/4[,.]?321/);
});

test("two connections on Monday, one repeats Tuesday, distinct interval still reports two",async t=>{
  const {db,send,change}=await setup(t,{CLOCK:"2026-12-14"});
  const a=secret(),b=secret();
  const packetFor=(k,period,extra=[])=>packet(k,[{...connected,period},...extra]);
  await send("/v1/counts",packetFor(a,"2026-12-14",[active]));
  await send("/v1/counts",packetFor(b,"2026-12-14"));
  await change({CLOCK:"2026-12-15"});
  await send("/v1/counts",packetFor(a,"2026-12-15"));
  const [{uniqueCount,events}]=await query(db,"SELECT count(DISTINCT k) uniqueCount, count(*) events FROM seen WHERE metric='connected_day'");
  assert.equal(uniqueCount,2);
  assert.equal(events,3);
  assert.deepEqual(await query(db,"SELECT n FROM totals WHERE metric='active_week' AND series='base'"),[{n:1}]);
});

test("compiled MCP respects consent, initial country, offline withdrawal and 90-day expiry",async t=>{
  const {mkdtempSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const {requestConsent,sessionIdentity,telemetryStatus,accessKeys,localReceipt}=await import("../../dist/telemetry/preferences.js");
  const {startSession}=await import("../../dist/telemetry/session.js");
  const {runTelemetry}=await import("../../dist/telemetry/cli.js");
  const now=Date.now();
  const at=days=>new Date(now+days*86400000).toISOString();
  const {db,ledger,mf,send,change}=await setup(t,{INSTANT:at(0)},1000,async()=>{
    throw Error("Unexpected outbound request");
  });
  const home=mkdtempSync(join(tmpdir(),"gsc-d1-client-"));
  const saved={...process.env};
  const vars={GSC_DATA_DIR:home,CI:"0",DO_NOT_TRACK:"0",GSC_TELEMETRY:"1",GSC_TELEMETRY_DISABLED:"0",OTEL_SDK_DISABLED:"false"};
  Object.assign(process.env,vars);
  t.after(()=>{
    for(const k of Object.keys(vars)) if(saved[k]===undefined) delete process.env[k]; else process.env[k]=saved[k];
    rmSync(home,{recursive:true,force:true});
  });
  const requests=[];
  const receive=async (endpoint,options)=>{
    requests.push({endpoint,body:JSON.parse(options.body)});
    const {signal,...init}=options;
    return mf.dispatchFetch(endpoint,{...init,cf:{country:"PE"}});
  };
  process.env.GSC_TELEMETRY="0";
  assert.equal(await requestConsent(false,"es",async()=>true),false);
  assert.equal(startSession(receive),undefined);
  process.env.GSC_TELEMETRY="1";
  assert.equal(await requestConsent(false,"es",async()=>false),false);
  assert.equal(startSession(receive),undefined);
  assert.ok(!sessionIdentity());
  assert.ok(!await localReceipt());
  assert.equal(requests.length,0);
  assert.equal(await sum(db,"seen"),0);
  assert.ok(await requestConsent(true,"es",async()=>true));
  const id=sessionIdentity();
  const session=startSession(receive,"client.example.invalid");
  t.after(()=>session.close());
  session.success();
  for(let i=0;i<200 && !await sum(db,"seen");i++) await new Promise(r=>setTimeout(r,10));
  assert.equal(await sum(db,"seen"),7);
  assert.equal(requests.length,1);
  assert.equal(requests[0].endpoint,"https://telemetry.gscmcp.dev/v1/counts");
  assert.deepEqual(Object.keys(requests[0].body).sort(),["consent","counts","installation_id","schema"]);
  assert.doesNotMatch(JSON.stringify(requests[0].body),/acceptedAt|locale|secret|example\.invalid/);
  assert.equal(requests[0].body.installation_id,id);
  assert.deepEqual(await query(db,"SELECT metric,label FROM totals WHERE series='country'"),
    [{metric:"first_seen",label:"PE"}]);
  assert.equal(await sum(db,"totals"),9);
  const [access_secret]=accessKeys().keys;
  assert.notEqual(access_secret,id);
  const access=async()=>await (await send("/v1/access",{access_secret})).json();
  const {records}=await access();
  assert.equal(records.length,7);
  assert.ok(records.some(row=>row.dimension==="other"));
  process.env.GSC_TELEMETRY="0";
  assert.equal(await runTelemetry(["withdraw"],receive),1);
  process.env.GSC_TELEMETRY="1";
  assert.equal(requests.length,1);
  assert.equal(startSession(receive),undefined);
  assert.deepEqual(await telemetryStatus(),{consent:false,pending:true,blocked:false});
  const receipt=await localReceipt();
  assert.ok(receipt?.endedAt && receipt.locale==="es" && receipt.notice===6);
  assert.doesNotMatch(JSON.stringify(receipt),/secret|installation_id|[0-9a-f]{64}/);
  assert.equal((await access()).records.length,7);
  let stoppedBeforeRequest=false;
  assert.equal(await runTelemetry(["withdraw"],async()=>{
    stoppedBeforeRequest = !sessionIdentity();
    return new Response(null,{status:503});
  }),1);
  assert.ok(stoppedBeforeRequest);
  await change({INGEST:"off", DAILY_LIMIT:"0"});
  assert.deepEqual(await telemetryStatus(),{consent:false,pending:true,blocked:false});
  assert.equal(await runTelemetry(["withdraw"],receive),0);
  assert.deepEqual(await localReceipt(),receipt);
  assert.equal(await runTelemetry(["withdraw"],receive),0);
  assert.deepEqual(await telemetryStatus(),{consent:false,pending:false,blocked:false});
  assert.equal(requests.length,2);
  assert.equal(requests[1].endpoint,"https://telemetry.gscmcp.dev/v1/delete");
  assert.deepEqual(Object.keys(requests[1].body),["deletion_secret","id_version"]);
  assert.equal(requests[1].body.id_version,2);
  assert.notEqual(access_secret,requests[1].body.deletion_secret);
  assert.ok(publicId(requests[1].body.deletion_secret)===id);
  assert.deepEqual(await access(),{records:[]});
  const checkStores=async days=>{
    const retained=days<90 ? 1 : 0;
    assert.equal(await sum(db,"seen"),0);
    assert.equal(await sum(db,"pending_erasure"),0);
    for (const table of ["totals","first_groups","consents"]) assert.equal(await sum(db,table),0);
    assert.equal(await sum(db,"suppressed"),retained);
    assert.equal(await sum(ledger,"erasures"),retained);
    assert.equal(await sum(db,"budget"),days<=1 ? 1 : 0);
    assert.equal(await sum(db,"coverage"),days<=63 ? 1 : 0);
  };
  await checkStores(0);
  for(const days of [1,2,63,64,89,90]){
    await change({INSTANT:at(days)});
    assert.equal((await (await mf.getWorker()).scheduled({cron:"5 0 * * *"})).outcome,"ok");
    await checkStores(days);
  }
});

test("configuration failures stay closed and a disabled receiver leaves the private dashboard available",async t=>{
  const {db,send,panel}=await setup(t,{KEYRING:"",ACCESS_AUD:""});
  assert.equal((await send("/v1/counts",packet(secret(),[first]))).status,503);
  assert.equal((await panel()).status,403);
  assert.equal(await sum(db,"budget"),0);
  const stopped=await setup(t,{DAILY_LIMIT:"0"});
  assert.equal((await stopped.send("/v1/counts",packet(secret(),[first]))).status,503);
  const response=await stopped.panel();
  assert.equal(response.status,200);
  assert.match(await response.text(),/Ingesta desactivada/);
});

test("the general dashboard records authorized reads separately and closes on archive failure", async t => {
  const {audit,db,panel,mf,send}=await setup(t);
  const events = () => query(audit,"SELECT * FROM panel_events ORDER BY result");
  assert.equal((await mf.dispatchFetch(url+"/dashboard",{headers:{
    "Cf-Access-Authenticated-User-Email":"owner@example.invalid", authorization:"Basic abc",
  }})).status,403);
  assert.deepEqual(await events(),[]);
  assert.equal((await panel()).status,200);
  const rows = await events();
  assert.deepEqual(rows.map(row=>row.result),["authorized","rendered"]);
  assert.equal(rows[0].view_id,rows[1].view_id);
  assert.match(rows[0].view_id,/^[0-9a-f-]{36}$/);
  for (const row of rows) {
    assert.equal(row.actor,"owner");
    assert.equal(row.action,"dashboard.read");
    assert.equal(new Date(row.at_utc).toISOString(),row.at_utc);
    assert.match(row.session_ref,/^[a-f0-9]{32}$/);
    assert.equal(row.session_ref,rows[0].session_ref);
    assert.deepEqual(Object.keys(row).sort(),["action","actor","at_utc","result","session_ref","view_id"]);
  }
  assert.equal(await db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='panel_events'").first("n"),0);
  await audit.prepare("CREATE TRIGGER fail_result BEFORE INSERT ON panel_events WHEN NEW.result='rendered' BEGIN SELECT RAISE(ABORT,'offline'); END").run();
  const failed=await panel();
  assert.equal(failed.status,503);
  assert.equal(await failed.text(),"");
  assert.equal((await events()).length,3);
  await audit.prepare("DROP TABLE panel_events").run();
  const unavailable=await panel();
  assert.equal(unavailable.status,503);
  assert.equal(unavailable.headers.get("x-test-rows"),"0,0");
  assert.equal((await send("/v1/delete",{deletion_secret:secret()})).status,204);
});

test("the audit rejects edits and duplicate or unrelated outcomes, and detects unfinished reads",async t=>{
  const {audit,panel}=await setup(t);
  for(const session of ["one","two"]) assert.equal((await panel(session)).status,200);
  const views=await query(audit,"SELECT DISTINCT session_ref FROM panel_events");
  assert.equal(views.length,2);
  const health=()=>audit.prepare("SELECT * FROM panel_audit_health").first();
  assert.deepEqual(await health(),{events:4,unattributed:0,failures:0,incomplete:0});
  const id="00000000-0000-4000-8000-000000000001";
  const append=(event,ref=views[0].session_ref)=>audit.prepare(
    "INSERT OR REPLACE INTO panel_events VALUES(?,'2001-01-01T00:00:00.000Z','owner','dashboard.read',?,?)"
  ).bind(id,event,ref).run();
  await assert.rejects(append("rendered"));
  await append("authorized");
  assert.equal((await health()).incomplete,1);
  await assert.rejects(append("authorized"));
  await assert.rejects(append("rendered",views[1].session_ref));
  await append("failed");
  await assert.rejects(append("rendered"));
  await assert.rejects(audit.prepare("DELETE FROM panel_events").run());
  await assert.rejects(audit.prepare("UPDATE panel_events SET session_ref=NULL").run());
  assert.deepEqual(await health(),{events:6,unattributed:0,failures:1,incomplete:0});
});

test("a failed analytics read records the failure and never returns dashboard data", async t => {
  const {audit,db,panel}=await setup(t);
  await db.prepare("DROP TABLE coverage").run();
  const response=await panel();
  assert.equal(response.status,503);
  assert.equal(await response.text(),"");
  assert.deepEqual(await query(audit,"SELECT result FROM panel_events ORDER BY result"),
    [{result:"authorized"},{result:"failed"}]);
});

test("quarantined recovery reapplies erasure after rotation and preserves an unrelated directory", async t=>{
  const old="v1:"+secret(), ring="v2:"+secret()+","+old;
  const source=await setup(t,{KEYRING:old});
  const copy=await setup(t,{KEYRING:old});
  const removed=secret(), kept=secret();
  // Reproduce the same snapshot in both isolated stores before the withdrawal.
  for(const target of [source,copy]) {
    for(const proof of [removed,kept]) {
      const res=await target.send("/v1/counts",packet(publicId(proof),[first,connected]));
      assert.equal(res.status,204);
    }
  }
  await copy.change({KEYRING:ring,INGEST:"off"});
  await copy.db.prepare("INSERT INTO coverage VALUES(?,1),('2026-09-21',1)").bind(day).run();
  await source.change({KEYRING:ring});
  const deletion=await source.send("/v1/delete",{deletion_secret:removed,id_version:2});
  assert.equal(deletion.status,204);
  const ledger=await query(source.ledger,"SELECT k,expires FROM erasures ORDER BY k");
  assert.deepEqual(ledger,await query(source.db,"SELECT k,expires FROM suppressed ORDER BY k"));
  assert.equal(await sum(source.db,"pending_erasure"),0);
  assert.equal(ledger.length,2);
  assert.equal(await sum(copy.db,"seen"),4);
  const {readFileSync}=await import("node:fs");
  const sql=readFileSync(new URL("../recovery/reconcile.sql",import.meta.url),"utf8");
  for(let run=0;run<2;run++) {
    await copy.db.batch([
      ...ledger.map(({k,expires})=>copy.db.prepare(
        "INSERT INTO suppressed VALUES(?,?) ON CONFLICT(k) DO UPDATE SET expires=max(expires,excluded.expires)"
      ).bind(k,expires)),
      ...sql.split(";").filter(s=>s.trim()).map(s=>copy.db.prepare(s)),
    ]);
  }
  assert.equal((await (await copy.mf.getWorker()).scheduled()).outcome,"ok");
  assert.deepEqual(await query(copy.db,"SELECT * FROM coverage"),[{day,verified:0}]);
  for(const table of ["seen","consents","first_groups","totals"]) {
    const sql="SELECT * FROM "+table+" ORDER BY 1,2,3";
    assert.deepEqual(await query(copy.db,sql),await query(source.db,sql));
  }
  assert.equal(await sum(copy.db,"suppressed"),2);
  assert.equal((await copy.send("/v1/counts",packet(publicId(removed),[connected]))).status,503);
  const read=async key=>(await copy.send("/v1/access",{access_secret:accessKey(key)})).json();
  assert.deepEqual(await read(removed),{records:[]});
  assert.equal((await read(kept)).records.length,2);
});

test("emergency recovery discards a restored private snapshot if subsequent deletions cannot be verified",async t=>{
  const {db,send}=await setup(t);
  const key=secret();
  await send("/v1/counts",packet(publicId(key),[connected]));
  const previous=await db.prepare("SELECT * FROM seen").first();
  assert.equal((await send("/v1/delete",{deletion_secret:key,id_version:2})).status,204);
  await db.prepare("INSERT INTO seen VALUES(?,?,?,?,?,?)")
    .bind(previous.k,previous.metric,previous.period,previous.dimension,previous.day,previous.eligible).run();
  const restored = await send("/v1/access",{access_secret:accessKey(key)});
  assert.equal(restored.status,200);
  assert.deepEqual(await restored.json(),{records:[]});
  const {readFileSync}=await import("node:fs");
  const sql=readFileSync(new URL("../recovery/discard.sql",import.meta.url),"utf8");
  await db.batch(sql.split(";").filter(s=>s.trim()).map(s=>db.prepare(s)));
  for (const table of ["seen","totals","coverage","consents","first_groups"]) assert.equal(await sum(db,table),0);
  assert.equal(await sum(db,"suppressed"),1);
});

test("the synthetic dashboards isolate Access sessions for the same owner and issuer", async t => {
  const issuer = "https://test.cloudflareaccess.com";
  const email = "owner@example.invalid";
  const pilotAudience = secret(), trialAudience = secret();
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  const certificates = async req => {
    assert.equal(req.url, issuer + "/cdn-cgi/access/certs");
    return Response.json({keys:[{ ...jwk, kid:"fixture" }]});
  };
  const now = Math.floor(Date.now()/1000);
  const issue = overrides => new SignJWT({
    type:"app", sub:"fixture", email, iss:issuer, exp:now+300, iat:now, ...overrides,
  }).setProtectedHeader({alg:"RS256",kid:"fixture"}).sign(privateKey);
  const pilot = await issue({aud:[pilotAudience]}), trial = await issue({aud:[trialAudience]});
  for (const [name, flags, audience, valid, other] of [
    ["pilot", {TEST_PILOT:true}, pilotAudience, pilot, trial],
    ["trial", {TEST_REHEARSAL:true,TEST_TRIAL:true}, trialAudience, trial, pilot],
  ]) {
    await t.test(name,async child => {
      const {mf} = await setup(child, {
        ...flags, INGEST:"off", DAILY_LIMIT:"0", ACCESS_EMAIL:email, ACCESS_AUD:audience, ACCESS_ISSUER:issuer,
      }, 1000, certificates);
      const visit = token => mf.dispatchFetch(url+"/dashboard", {
        headers:{"Cf-Access-Jwt-Assertion":token,"Cf-Access-Authenticated-User-Email":email},
      });
      const signed = overrides => issue({aud:[audience],...overrides});
      for (const bad of ["invalid", other, await signed({email:"other@example.invalid"}),
          await signed({iss:"https://other.cloudflareaccess.com"}), await signed({exp:now-30}),
          await signed({exp:undefined}), await signed({type:"org"}), await signed({sub:""})]) {
        const denied = await visit(bad);
        assert.equal(denied.status,403);
        assert.equal(await denied.text(),"");
      }
      const result = await visit(valid);
      assert.equal(result.status,200);
      assert.match(result.headers.get("cache-control"), /no-store/);
      const html = await result.text();
      assert.match(html,/Solo datos sintéticos/);
      assert.match(html,/Ingesta desactivada/);
      assert.match(html,/0 de 28 días verificados/);
      assert.ok(!html.includes(email) && !html.includes(valid));
    });
  }
});

test("pilot diagnostics distinguish operational failures without copying raw errors", async t => {
  const key = secret();
  const auth = {"X-GSC-Pilot":key};
  const payload = {schema:1,installation_id:secret(),counts:[connected]};
  const {db,send,change} = await setup(t,{TEST_PILOT:true,PILOT_TOKEN:key,INGEST:"off"});
  const check = async (status, reason, headers=auth) => {
    const res = await send("/v1/counts",payload,"DE",headers);
    assert.equal(res.status,status);
    assert.equal(res.headers.get("X-GSC-Pilot-Reason"),reason);
    assert.equal(await res.text(),"");
  };
  await check(403,null,{});
  await check(503,"paused");
  await change({INGEST:"on", DAILY_LIMIT:"1"});
  await db.prepare("CREATE TRIGGER fail BEFORE INSERT ON budget BEGIN SELECT RAISE(ABORT,'PRIVATE'); END").run();
  await check(503,"storage");
  await db.prepare("DROP TRIGGER fail").run();
  await check(204,null);
  await check(429,"quota");
  await change({KEYRING:"invalid"});
  await check(503,"settings");
  const local = await setup(t,{INGEST:"off"});
  const closed = await local.send("/v1/counts",payload);
  assert.equal(closed.headers.has("X-GSC-Pilot-Reason"),false);
  assert.doesNotMatch(await (await local.panel()).text(), /Solo datos sintéticos/);
});

test("only retry transient timer failures, once, suppressing the internal error", async t => {
  const key = secret();
  const {mf,change} = await setup(t,{TEST_PILOT:true,PILOT_TOKEN:key});
  for (const failure of ["busy","terminal","transient"]) {
    await change({TEST_EXPIRY_FAILURE:failure});
    const res=await mf.dispatchFetch(url+"/_expiry",{method:"POST",headers:{"X-GSC-Pilot":key}});
    if (failure==="transient") {
      assert.equal(res.status,200);
      assert.deepEqual(await res.json(),{recovered:true});
    } else {
      assert.equal(res.status,503);
      assert.equal(res.headers.get("X-GSC-Pilot-Reason"),failure==="busy"?"expiry-busy":"expiry");
      assert.equal(await res.text(),"");
    }
  }
});

test("pilot expiry wakes without traffic, removes expired records and rearms at 00:05 UTC", async t => {
  const key = secret();
  const { mf,db } = await setup(t, {TEST_PILOT:true, PILOT_TOKEN:key});
  const endpoint = url + "/_expiry";
  const timer = async (method="GET") => (await mf.dispatchFetch(endpoint, {
    method, headers:{"X-GSC-Pilot":key},
  })).json();
  assert.equal((await mf.dispatchFetch(endpoint,{method:"POST"})).status,403);
  assert.equal((await timer()).next,null);
  await db.prepare("INSERT INTO budget VALUES('2001-01-01',1),('2099-01-01',2)").run();
  const start = await timer("POST");
  assert.ok(start.next);
  assert.equal((await timer("POST")).next,start.next);
  await delay(5200);
  for(let i=0; i<50 && await sum(db,"budget")>1; i++) await delay(100);
  assert.deepEqual(await query(db,"SELECT used FROM budget"),[{used:2}]);
  const status = await timer();
  assert.equal(status.failed,null);
  assert.ok(status.completed && status.next > status.completed);
  assert.equal(status.next % 86400000,300000);
});

const probe = async mf => (await (await mf.getWorker()).scheduled({cron:"*/15 * * * *"})).outcome;

test("ledger outage leaves local erasure effective, retries all key versions and preserves expiry",async t=>{
  const {db,ledger,mf,send,change}=await setup(t,{KEYRING:"v2:"+secret()+",v1:"+secret()});
  const proof=secret();
  const payload=packet(publicId(proof),[connected]);
  assert.equal((await send("/v1/counts",payload)).status,204);
  await ledger.prepare(`CREATE TRIGGER unavailable BEFORE INSERT ON erasures
    WHEN NEW.k LIKE 'v1:%' BEGIN SELECT RAISE(ABORT,'PRIVATE'); END`).run();
  const remove=()=>send("/v1/delete",{deletion_secret:proof,id_version:2});
  const res=await remove();
  assert.equal(res.status,503);
  assert.equal(await res.text(),"");
  assert.equal(await sum(db,"seen"),0);
  assert.equal(await sum(db,"pending_erasure"),2);
  assert.equal(await sum(ledger,"erasures"),0);
  assert.equal(await probe(mf),"exception");
  assert.equal((await send("/v1/counts",payload)).status,204);
  assert.equal(await sum(db,"seen"),0);
  await change({CLOCK:"2026-12-21",INGEST:"off"});
  await ledger.prepare("DROP TRIGGER unavailable").run();
  assert.equal(await probe(mf),"ok");
  assert.equal(await probe(mf),"ok");
  assert.equal(await sum(db,"pending_erasure"),0);
  const rows=await query(ledger,"SELECT * FROM erasures ORDER BY k");
  assert.deepEqual(rows,await query(db,"SELECT * FROM suppressed ORDER BY k"));
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.expires==="2027-03-20"));
  assert.ok(!JSON.stringify(rows).includes(proof));
  await change({CLOCK:"2027-03-20"});
  assert.equal((await (await mf.getWorker()).scheduled()).outcome,"ok");
  assert.equal(await sum(ledger,"erasures"),0);
  assert.equal(await sum(db,"suppressed"),0);
});

test("a late acknowledgment failure is safely repeatable and rotated keys are delivered",async t=>{
  const old="v1:"+secret();
  const {db,ledger,send,change,mf}=await setup(t,{KEYRING:old});
  const proof=secret();
  await db.prepare(`CREATE TRIGGER unavailable BEFORE DELETE ON pending_erasure
    BEGIN SELECT RAISE(ABORT,'unavailable'); END`).run();
  assert.equal((await send("/v1/delete",{deletion_secret:proof})).status,503);
  assert.equal(await sum(ledger,"erasures"),1);
  assert.equal(await sum(db,"pending_erasure"),1);
  await db.prepare("DROP TRIGGER unavailable").run();
  await change({KEYRING:"v2:"+secret()+","+old});
  assert.equal((await send("/v1/counts",packet(derive(proof),[connected]))).status,204);
  assert.equal(await sum(db,"seen"),0);
  assert.equal(await sum(db,"pending_erasure"),2);
  assert.equal(await probe(mf),"ok");
  assert.equal(await sum(ledger,"erasures"),2);
  assert.equal(await sum(db,"pending_erasure"),0);
});

test("a failed first audit append persists a signal outside the archive and never blocks erasure",async t=>{
  const {db,audit,panel,send,mf}=await setup(t);
  assert.equal(await probe(mf),"ok");
  await audit.prepare("CREATE TRIGGER unavailable BEFORE INSERT ON panel_events BEGIN SELECT RAISE(ABORT,'failed'); END").run();
  assert.equal((await panel()).status,503);
  assert.equal(await sum(audit,"panel_events"),0);
  await audit.prepare("DROP TRIGGER unavailable").run();
  assert.equal((await panel()).status,200);
  assert.equal(await probe(mf),"exception");
  assert.equal(await sum(db,"audit_fault"),1);
  assert.equal((await send("/v1/delete",{deletion_secret:secret()})).status,204);
});

test("manual retries after rotation do not renew either block or the independent copy",async t=>{
  const old="v1:"+secret(), proof=secret();
  const {db,ledger,send,change}=await setup(t,{KEYRING:old});
  const remove=()=>send("/v1/delete",{deletion_secret:proof,id_version:2});
  assert.equal((await remove()).status,204);
  await change({CLOCK:"2026-12-23",KEYRING:"v2:"+secret()+","+old});
  assert.equal((await remove()).status,204);
  const original=[{expires:"2027-03-20"},{expires:"2027-03-20"}];
  assert.deepEqual(await query(db,"SELECT expires FROM suppressed"),original);
  assert.deepEqual(await query(ledger,"SELECT expires FROM erasures"),original);
});

test("general maintenance expires both stores independently and reports a partial outage",async t=>{
  for (const failed of ["statistics","ledger"]) {
    await t.test(failed, async child=>{
      const {db,ledger,mf}=await setup(child,{INGEST:"off",DAILY_LIMIT:"0"});
      await db.prepare("INSERT INTO budget VALUES('2000-01-01',1),(?,1)").bind(day).run();
      await ledger.prepare("INSERT INTO erasures VALUES(?,?),(?,date(?,'+1 day'))")
        .bind("v1:"+secret(),day,"v1:"+secret(),day).run();
      if (failed==="statistics") await db.prepare("DROP TABLE coverage").run();
      else await ledger.prepare("DROP TABLE erasures").run();
      const result=await (await mf.getWorker()).scheduled({cron:"5 0 * * *"});
      assert.equal(result.outcome,"exception");
      if (failed==="statistics") {
        assert.deepEqual(await query(ledger,"SELECT expires FROM erasures"),[{expires:"2026-12-21"}]);
      } else {
        assert.deepEqual(await query(db,"SELECT day FROM budget"),[{day}]);
      }
    });
  }
});

test("a missing ledger row or disabled delivery trigger is detected even with an empty queue",async t=>{
  const {db,ledger,mf,send}=await setup(t);
  assert.equal((await send("/v1/delete",{deletion_secret:secret()})).status,204);
  await ledger.prepare("DELETE FROM erasures").run();
  assert.equal(await sum(db,"pending_erasure"),0);
  assert.equal((await (await mf.getWorker()).scheduled()).outcome,"exception");
  await db.prepare("DROP TRIGGER queue_erasure").run();
  assert.equal(await probe(mf),"exception");
});

test("a bounded retry leaves the remaining rows visible and finishes on the next check",async t=>{
  const {db,ledger,mf}=await setup(t);
  await db.batch(Array.from({length:33},()=>db.prepare(
    "INSERT INTO suppressed VALUES(?,'2027-03-20')").bind("v1:"+secret())));
  assert.equal(await probe(mf),"exception");
  assert.equal(await sum(ledger,"erasures"),32);
  assert.equal(await sum(db,"pending_erasure"),1);
  assert.equal(await probe(mf),"ok");
  assert.equal(await sum(ledger,"erasures"),33);
  assert.equal(await sum(db,"pending_erasure"),0);
});

test("a public declaration is required before counting and cannot be replaced by a repeat",async t=>{
  const {db,send,change}=await setup(t,{TEST_COUNTRY_READS:true});
  const id=secret();
  const base={installation_id:id, counts:[connected]};
  const push=value=>send("/v1/counts",value);
  for (const value of [{...base,schema:1},{...base,schema:2,consent:{...choice,notice:5}},
      {...base,schema:2,counts:[first]}, {...base,schema:2,counts:[first],consent:{...choice,language:"xx"}}]) {
    const res=await push(value);
    assert.equal(res.status,400);
    assert.equal(res.headers.get("x-test-country-reads"),"0");
  }
  assert.equal((await push({...base,schema:2})).status,409);
  for(const table of ["seen","consents","first_groups","totals","budget"]) assert.equal(await sum(db,table),0);
  assert.equal((await push(packet(id,[connected]))).status,204);
  assert.equal((await push({...packet(id,[active]),consent:{...choice,language:"es"}})).status,409);
  assert.equal(await sum(db,"seen"),1);
  assert.equal((await push({schema:2,installation_id:id,counts:[active]})).status,204);
  await change({CLOCK:"2026-12-21"});
  assert.equal((await push(packet(id,[{...connected,period:"2026-12-21"}]))).status,204);
  assert.deepEqual(await query(db,"SELECT notice,language,action,accepted_day,received_day FROM consents"),
    [{...choice,received_day:day}]);
  assert.equal(await sum(db,"first_groups"),0);
});

test("withdrawal rolls back exactly one contribution across shared labels, rotation, replays and partial failures",async t=>{
  const old="v1:"+secret();
  const {db,send,change,ledger}=await setup(t,{KEYRING:old});
  const removed=secret(), kept=secret(), other=secret();
  const snapshot=()=>query(db,"SELECT metric,period,series,label,n FROM totals ORDER BY 1,2,3,4");
  const erase=key=>send("/v1/delete",{deletion_secret:key,id_version:2});
  const access=async key=>(await send("/v1/access",{access_secret:accessKey(key)})).json();
  const payload=key=>packet(publicId(key),[first,connected,active,client,daily,activation,monthly,version]);
  for(const key of [removed,kept,other]) {
    const batch=payload(key);
    if(key===other) batch.counts[0]={...first,origin:"unknown"};
    assert.equal((await send("/v1/counts",batch,key===other?"CL":"PE")).status,204);
  }
  const initial=await snapshot();
  assert.equal(initial.find(r=>r.label==="PE").n,2);
  const preserved=await access(kept);
  assert.deepEqual(preserved.first_observation,{country:"PE",origin:"new"});
  assert.deepEqual(preserved.consent,{...choice,received_day:day});
  await change({KEYRING:"v2:"+secret()+","+old});
  assert.equal((await send("/v1/counts",payload(removed),"ES")).status,204);
  assert.deepEqual(await access(removed),preserved);
  assert.deepEqual(await snapshot(),initial);
  await change({INGEST:"off"});
  await db.prepare("CREATE TRIGGER break_retraction BEFORE UPDATE ON totals BEGIN SELECT RAISE(ABORT,'test'); END").run();
  assert.equal((await erase(removed)).status,503);
  assert.deepEqual(await access(removed),preserved);
  assert.equal(await sum(db,"suppressed"),0);
  assert.deepEqual(await snapshot(),initial);
  await db.prepare("DROP TRIGGER break_retraction").run();
  assert.equal((await erase(removed)).status,204);
  assert.equal((await erase(removed)).status,204);
  assert.deepEqual(await access(removed),{records:[]});
  assert.deepEqual(await access(kept),preserved);
  assert.deepEqual((await access(other)).first_observation,{country:"CL",origin:"unknown"});
  const expected=initial.map(r=>({...r,n:r.n-Number(r.series==="base"||r.label==="PE"||r.label==="new")}));
  assert.deepEqual(await snapshot(),expected);
  for(const table of ["consents","first_groups"]) assert.equal(await sum(db,table),2);
  assert.equal(await sum(ledger,"erasures"),2);
  await change({INGEST:"on"});
  assert.equal((await send("/v1/counts",payload(removed))).status,204);
  assert.deepEqual(await snapshot(),expected);
  assert.equal(await sum(db,"consents"),2);
  for(const key of [other,kept]) assert.equal((await erase(key)).status,204);
  for(const table of ["seen","totals","first_groups","consents","pending_erasure"]) assert.equal(await sum(db,table),0);
  assert.equal(await sum(db,"budget"),1);
});

test("expiry unlinks the initial country first, keeps shared labels and drops evidence with the last mark",async t=>{
  const {db,send,change,mf}=await setup(t,{CLOCK:"2026-12-14"});
  const id=secret();
  const count=()=>query(db,"SELECT label,n FROM totals WHERE series='country'");
  assert.equal((await send("/v1/counts",packet(id,[first]))).status,204);
  await change({CLOCK:"2026-12-15"});
  assert.equal((await send("/v1/counts",packet(secret(),[first]))).status,204);
  assert.equal((await send("/v1/counts",{schema:2,installation_id:id,counts:[active]})).status,204);
  assert.deepEqual(await count(),[{label:"PE",n:2}]);
  const expire=async day=>{
    await change({CLOCK:day});
    assert.equal((await (await mf.getWorker()).scheduled()).outcome,"ok");
  };
  await expire("2027-03-14");
  assert.deepEqual(await count(),[{label:"PE",n:1}]);
  assert.equal(await sum(db,"consents"),2);
  assert.equal(await sum(db,"first_groups"),1);
  await expire("2027-03-15");
  for(const table of ["seen","totals","consents","first_groups"]) assert.equal(await sum(db,table),0);
});

test("a delayed purge cannot authorize a stale opt-in after 90 idle days", async t => {
  const {db,send,change} = await setup(t);
  const id = secret();
  assert.equal((await send("/v1/counts",packet(id,[first,connected]))).status,204);
  const later = "2027-03-20";
  await change({CLOCK:later});
  const batch = packet(id,[{...connected,period:later}]);
  assert.equal((await send("/v1/counts",{...batch,consent:undefined})).status,409);
  assert.equal((await send("/v1/counts",batch)).status,400);
  assert.equal(await sum(db,"first_groups"),1);
  const fresh = {...batch,consent:{...choice,accepted_day:later}};
  assert.equal((await send("/v1/counts",fresh)).status,204);
  assert.equal(await sum(db,"first_groups"),0);
  assert.deepEqual(await query(db,"SELECT accepted_day,received_day FROM consents"),
    [{accepted_day:later,received_day:later}]);
  assert.deepEqual(await query(db,"SELECT period,n FROM totals"),[{period:later,n:1}]);
});

test("expiry of a deletion marker cannot restore an old grant or interrupt another active directory", async t => {
  const {db,ledger,mf,send,change} = await setup(t);
  const proof=secret(), withdrawn=publicId(proof), live=publicId(secret());
  const batch=(id,period,declare=false)=>({
    schema:2,installation_id:id,counts:[{...connected,period}],
    ...(declare?{consent:{...choice,accepted_day:day}}:{}),
  });
  for(const id of [withdrawn,live]) assert.equal((await send("/v1/counts",batch(id,day,true))).status,204);
  assert.equal((await send("/v1/delete",{deletion_secret:proof,id_version:2})).status,204);
  const before="2027-03-19", boundary="2027-03-20";
  await change({CLOCK:before});
  assert.equal((await send("/v1/counts",batch(withdrawn,before,true))).status,204);
  assert.equal((await send("/v1/counts",batch(live,before))).status,204);
  assert.equal(await sum(db,"consents"),1);
  await change({CLOCK:boundary});
  assert.equal((await (await mf.getWorker()).scheduled()).outcome,"ok");
  assert.equal(await sum(db,"suppressed"),0);
  assert.equal(await sum(ledger,"erasures"),0);
  assert.equal((await send("/v1/counts",batch(withdrawn,boundary,true))).status,400);
  assert.equal((await send("/v1/counts",batch(withdrawn,boundary))).status,409);
  assert.equal((await send("/v1/counts",batch(live,boundary))).status,204);
  assert.equal(await sum(db,"seen"),2);
  assert.equal(await sum(db,"consents"),1);
  assert.deepEqual(await query(db,"SELECT accepted_day,received_day FROM consents"),[{accepted_day:day,received_day:day}]);
});

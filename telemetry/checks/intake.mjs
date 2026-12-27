import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { runtime, day, secret, choice } from "./runtime.mjs";

const config = JSON.parse(readFileSync(new URL("../wrangler.production.jsonc",import.meta.url)));
const [daily,probe] = config.triggers.crons;
const host = "https://telemetry.gscmcp.dev";
const on = { INGEST:"on", DAILY_LIMIT:"1000" };
const post = body => ({ method:"POST", headers:{"Content-Type":"application/json"},
  body:JSON.stringify(body), cf:{country:"PE"} });
const packet = () => ({ schema:2, consent:choice, installation_id:secret(),
  counts:[{metric:"connected_day",period:day}] });

async function fixture(t,extra={}) {
  const f = await runtime({ ...config.vars, TEST_INTAKE:true, TEST_COUNTRY_READS:true, ...extra },
    120, () => { throw Error("Offline only"); });
  t.after(() => f.mf.dispose());
  const run = async cron => (await (await f.mf.getWorker()).scheduled({cron})).outcome;
  const submit = body => f.mf.dispatchFetch(host+"/v1/counts",post(body));
  return { ...f, run, submit };
}

test("public intake serves only the three HTTPS data paths, with no panel or pilot credentials",async t=>{
  const {mf,submit,change,db} = await fixture(t);
  assert.equal((await submit(packet())).status,503);
  await change(on);
  for (const target of [host+"/dashboard",host+"/_expiry",host+"/v1/counts?secret=x",
    "https://trial.gscmcp.dev/v1/counts","http://telemetry.gscmcp.dev/v1/access"]) {
    assert.equal((await mf.dispatchFetch(target,post(packet()))).status,404);
  }
  assert.equal((await mf.dispatchFetch(host+"/v1/counts")).status,405);
  for (const header of ["X-GSC-Pilot","X-GSC-Invitation","X-GSC-Rehearsal"]) {
    const opts=post(packet());
    opts.headers[header]=secret();
    assert.equal((await mf.dispatchFetch(host+"/v1/counts",opts)).status,403);
  }
  for (const limit of ["0","1001","-1","1e3",""]) {
    await change({DAILY_LIMIT:limit});
    assert.equal((await submit(packet())).status,503);
  }
  assert.equal(await db.prepare("SELECT count(*) n FROM seen").first("n"),0);
  await change({DAILY_LIMIT:"1"});
  assert.equal((await submit(packet())).status,204);
  assert.equal((await submit(packet())).status,429);
});

test("public maintenance checks freshness, retries erasures and tolerates a populated database",async t=>{
  const {run,submit,change,db,ledger} = await fixture(t,on);
  assert.equal(await run(probe),"exception");
  assert.equal(await run(daily),"ok");
  assert.equal((await submit(packet())).status,204);
  await db.prepare("INSERT INTO suppressed VALUES(?,'2027-01-15')").bind("v1:"+secret()).run();
  assert.equal(await run(probe),"ok");
  assert.equal(await ledger.prepare("SELECT count(*) n FROM erasures").first("n"),1);
  await change({CLOCK:"2026-12-22",INGEST:"off",DAILY_LIMIT:"0"});
  assert.equal(await run(probe),"exception");
  assert.equal(await run("unexpected"),"exception");
  assert.equal(await run(daily),"ok");
  assert.equal(await run(probe),"ok");
  await change({CLOCK:"2027-03-20"});
  assert.equal(await run(daily),"ok");
  assert.equal(await db.prepare("SELECT count(*) n FROM seen").first("n"),0);
  assert.equal(await ledger.prepare("SELECT count(*) n FROM erasures").first("n"),0);
});

test("an invalid keyring or a failed purge is detected while paused, without disabling expiry",async t=>{
  const {run,change,audit} = await fixture(t,{KEYRING:"invalid"});
  assert.equal(await run(daily),"ok");
  assert.equal(await run(probe),"exception");
  await change({KEYRING:"v2:"+secret()+",v1:"+secret()});
  assert.equal(await run(probe),"ok");
  await audit.prepare("UPDATE retention_status SET last_failure=last_success").run();
  assert.equal(await run(probe),"exception");
  await change({CLOCK:"2026-12-21"});
  assert.equal(await run(daily),"ok");
  assert.equal(await run(probe),"ok");
});

test("public client and intake: refusal, grant, first country, paused access, withdrawal and replay",async t=>{
  const now=new Date().toISOString();
  const {mf,db,ledger,change,run} = await fixture(t,{...on,INSTANT:now});
  const root=mkdtempSync(join(tmpdir(),"gsc-intake-"));
  const oldEnv=process.env;
  process.env={...oldEnv, HOME:root, USERPROFILE:root, GSC_DATA_DIR:join(root,"synthetic"),
    CI:"0", GSC_UPDATE_CHECK:"0", GSC_TELEMETRY_DISABLED:"0", DO_NOT_TRACK:"0", OTEL_SDK_DISABLED:"false"};
  delete process.env.GSC_TELEMETRY;
  t.after(()=>{process.env=oldEnv; rmSync(root,{recursive:true,force:true});});
  const prefs=await import("../../dist/telemetry/preferences.js");
  const {startSession}=await import("../../dist/telemetry/session.js");
  const {runTelemetry}=await import("../../dist/telemetry/cli.js");
  const {countsURL,accessURL,deletionURL}=await import("../../dist/telemetry/policy.js");
  assert.deepEqual([countsURL,accessURL,deletionURL],["counts","access","delete"].map(k=>host+"/v1/"+k));
  const sent=[];
  const receive=async(url,options)=>{
    const response=await mf.dispatchFetch(url,{method:options.method,body:options.body,
      headers:options.headers,cf:{country:"PE"}});
    sent.push({url,options,status:response.status,geo:response.headers.get("x-test-country-reads")});
    return response;
  };
  let prompts=0;
  assert.equal(startSession(receive),undefined);
  assert.equal(await prefs.requestConsent(false,"es",async()=>{prompts++;return false;}),false);
  assert.equal(await prefs.requestConsent(false,"en",async()=>{prompts++;return true;}),false);
  assert.equal(prompts,1);
  assert.equal(startSession(receive),undefined);
  assert.equal(prefs.sessionIdentity(),undefined);
  assert.equal(sent.length,0);
  assert.equal(await prefs.requestConsent(true,"es",async()=>true),true);
  assert.equal(sent.length,0);
  const session=startSession(receive,"fixture.example.invalid");
  assert.ok(session);
  try {
    session.success();
    for(let i=0;i<200 && !sent.length;i++) await delay(20);
    assert.equal(sent.length,1);
  } finally {session.close();}
  const first=sent[0];
  assert.equal(first.url,countsURL);
  assert.equal(first.status,204);
  assert.equal(first.geo,"1");
  assert.equal(first.options.credentials,"omit");
  assert.equal(first.options.redirect,"error");
  assert.deepEqual(Object.keys(first.options.headers),["Content-Type"]);
  assert.ok(!/example\.invalid|secret|locale|query|https:/i.test(first.options.body));
  const grant={notice:6,language:"es",action:"opt_in",accepted_day:now.slice(0,10)};
  assert.deepEqual(JSON.parse(first.options.body).consent,grant);
  const key=prefs.accessKeys().keys[0];
  const access=async()=>{
    const r=await mf.dispatchFetch(accessURL,post({access_secret:key}));
    assert.equal(r.status,200);
    assert.equal(r.headers.get("x-test-country-reads"),"0");
    const report=await r.json();
    if (report.records.length) {
      assert.deepEqual(report.consent,{...grant,received_day:now.slice(0,10)});
      assert.deepEqual(report.first_observation,{country:"PE",origin:"unknown"});
    } else assert.deepEqual(report,{records:[]});
    return report.records.length;
  };
  const replay=()=>mf.dispatchFetch(countsURL,post(JSON.parse(first.options.body)));
  const count=(table)=>db.prepare("SELECT count(*) n FROM "+table).first("n");
  assert.equal(await access(),7);
  const countries = async () => (await db.prepare(
    "SELECT metric,label,n FROM totals WHERE series='country'").all()).results;
  assert.deepEqual(await countries(),[{metric:"first_seen",label:"PE",n:1}]);
  assert.equal((await mf.dispatchFetch(countsURL,{
    ...post(JSON.parse(first.options.body)),cf:{country:"ES"},
  })).status,204);
  assert.deepEqual(await countries(),[{metric:"first_seen",label:"PE",n:1}]);
  assert.equal(await run(daily),"ok");
  await change(config.vars);
  assert.equal((await replay()).status,503);
  assert.equal(await access(),7);
  assert.equal(await runTelemetry(["withdraw"],receive),0);
  assert.equal(sent.length,2);
  assert.equal(sent[1].url,deletionURL);
  assert.equal(sent[1].geo,"0");
  assert.equal(sent[1].status,204);
  assert.equal(await access(),0);
  assert.equal(startSession(receive),undefined);
  for (const table of ["consents","first_groups","totals","pending_erasure"]) assert.equal(await count(table),0);
  assert.equal(await ledger.prepare("SELECT count(*) n FROM erasures").first("n"),1);
  await change(on);
  assert.equal((await replay()).status,204);
  assert.equal(await count("seen"),0);
  assert.equal(await run(probe),"ok");
});

test("a missing retraction guard prevents a false deletion acknowledgement and trips the probe",async t=>{
  const {mf,db,run}=await fixture(t);
  assert.equal(await run(daily),"ok");
  await db.prepare("DROP TRIGGER retract_first").run();
  const res=await mf.dispatchFetch(host+"/v1/delete",post({deletion_secret:secret(),id_version:2}));
  assert.equal(res.status,503);
  assert.equal(await db.prepare("SELECT count(*) n FROM suppressed").first("n"),0);
  assert.equal(await run(probe),"exception");
});

// Explicit remote test. Run from telemetry/ with the pilot key on stdin.
// Never import a user's preferences or use any Google credentials.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { runTelemetry } from "../../dist/telemetry/cli.js";
import { report } from "../../dist/telemetry/rights.js";
import { accessKeys, disableTelemetry, requestConsent, deleteTelemetry, sessionIdentity } from "../../dist/telemetry/preferences.js";
import { startSession } from "../../dist/telemetry/session.js";
import { accessURL, countsURL, deletionURL, telemetryReceiver } from "../../dist/telemetry/policy.js";

const token=readFileSync(0,"utf8").trim();
if(!/^[0-9a-f]{64}$/.test(token)) throw Error("Provide the private synthetic pilot key on stdin");
assert.equal(countsURL,"https://telemetry.gscmcp.dev/v1/counts");
assert.equal(accessURL,"https://telemetry.gscmcp.dev/v1/access");
assert.equal(deletionURL,"https://telemetry.gscmcp.dev/v1/delete");
const root=mkdtempSync(join(tmpdir(),"gsc-pilot-"));
process.env.GSC_DATA_DIR=root;
let first;
const results=[];
const sessions=[];
const receive=async (url, options)=>{
  const response=await telemetryReceiver(url, {
    ...options, headers:{...options.headers,"X-GSC-Pilot":token},
  });
  const reason = response.headers.get("X-GSC-Pilot-Reason");
  console.log(new URL(url).pathname, response.status, response.headers.get("cache-control"),
    ["paused","settings","quota","burst","receiver","storage","limiter"].includes(reason) ? reason : "");
  if (url===countsURL) {
    first ??= options;
    results.push(response.status);
  }
  return response;
};
// Malformed bodies cannot write even if a route accidentally lost its guard.
async function checkPrivateRoutes() {
  for (const url of [countsURL,accessURL,deletionURL]) {
    const res=await telemetryReceiver(url,{method:"POST",headers:{"Content-Type":"application/json"},
      body:"{}",signal:AbortSignal.timeout(5000)});
    await res.body?.cancel();
    assert.equal(res.status,403,"The pilot must reject anonymous requests before parsing");
  }
}
async function readRecords(access_secret) {
  const res=await receive(accessURL,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({access_secret}),signal:AbortSignal.timeout(5000)});
  assert.equal(res.status,200,"Deploy a compatible private receiver before writing test data");
  assert.match(res.headers.get("cache-control")??"",/no-store/);
  const result=report.safeParse(await res.json());
  assert.ok(result.success,"Invalid activity report");
  return result.data.records;
}
async function waitFor(n) {
  for(let i=0; i<150 && results.length<n; i++) await sleep(20);
  assert.equal(results[n-1],204,"Missing synthetic batch");
}
try {
  assert.equal(startSession(receive,"codex"),undefined);
  assert.equal(await requestConsent(false,"es",async()=>false),false);
  assert.equal(startSession(receive,"codex"),undefined);
  assert.equal(results.length,0);
  await checkPrivateRoutes();
  const unrelated=randomBytes(32).toString("hex");
  assert.equal((await readRecords(unrelated)).length,0);
  assert.equal(await requestConsent(true,"es",async()=>true),true);
  const firstSession=startSession(receive,"codex");
  sessions.push(firstSession);
  await waitFor(1);
  firstSession.success();
  await waitFor(2);
  firstSession.close();
  const secondSession=startSession(receive,"cursor");
  sessions.push(secondSession);
  secondSession.success();
  await waitFor(3);
  secondSession.close();
  assert.equal((await receive(countsURL,{...first,signal:AbortSignal.timeout(3000)})).status,204);
  const [key]=accessKeys().keys;
  const rows=await readRecords(key);
  // Two clients share a single directory. Replaying the first packet must
  // leave one connection and one version, with both client families present.
  assert.deepEqual(rows.map(r=>[r.metric,r.dimension]),[
    ["active_client_week","codex"],["active_client_week","cursor"],
    ["active_day",""],["active_month",""],["active_version_week","1.4.0"],
    ["active_week",""],["connected_day",""],["first_seen",""],
  ]);
  assert.equal((await readRecords(unrelated)).length,0);
  await disableTelemetry();
  assert.equal(sessionIdentity(),undefined);
  assert.deepEqual(await readRecords(key),rows);
  assert.equal(sessionIdentity(),undefined);
  assert.equal(await runTelemetry(["delete"],receive),0);
  assert.equal((await readRecords(key)).length,0);
  assert.equal(sessionIdentity(),undefined);
  // Replay a previously accepted synthetic packet after deletion, testing suppression.
  assert.equal((await receive(countsURL,{...first,signal:AbortSignal.timeout(3000)})).status,204);
  assert.equal((await readRecords(key)).length,0);
  console.log("Two clients shared eight synthetic records. Isolation, withdrawal, erasure and replay passed.");
} finally {
  for (const session of sessions) session?.close();
  const deletion=await deleteTelemetry(async proof=>
    (await receive(deletionURL,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(proof),signal:AbortSignal.timeout(4000)})).status===204);
  if(deletion==="pending") throw Error("Deletion pending. Preserve synthetic fixture at "+root);
  rmSync(root,{recursive:true,force:true});
}

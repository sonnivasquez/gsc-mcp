// Explicit remote test. Run from telemetry/ with the pilot key on stdin.
// Never import a user's preferences or use any Google credentials.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { runTelemetry } from "../../dist/telemetry/cli.js";
import { requestConsent, deleteTelemetry, sessionIdentity } from "../../dist/telemetry/preferences.js";
import { startSession } from "../../dist/telemetry/session.js";
import { countsURL, deletionURL, telemetryReceiver } from "../../dist/telemetry/policy.js";

const token=readFileSync(0,"utf8").trim();
if(!/^[0-9a-f]{64}$/.test(token)) throw Error("Provide the private synthetic pilot key on stdin");
assert.equal(countsURL,"https://telemetry.gscmcp.dev/v1/counts");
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
async function waitFor(n) {
  for(let i=0; i<150 && results.length<n; i++) await sleep(20);
  assert.equal(results[n-1],204,"Missing synthetic batch");
}
try {
  assert.equal(startSession(receive,"codex"),undefined);
  assert.equal(await requestConsent(false,"es",async()=>false),false);
  assert.equal(startSession(receive,"codex"),undefined);
  assert.equal(results.length,0);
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
  assert.equal(await runTelemetry(["delete"],receive),0);
  assert.equal(sessionIdentity(),undefined);
  // Replay a previously accepted synthetic packet after deletion, testing suppression.
  assert.equal((await receive(countsURL,{...first,signal:AbortSignal.timeout(3000)})).status,204);
  console.log("Synthetic connection, success, second client, repeat, erasure and replay complete.");
} finally {
  for (const session of sessions) session?.close();
  const deletion=await deleteTelemetry(async ({deletion_secret})=>
    (await receive(deletionURL,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({deletion_secret}),signal:AbortSignal.timeout(4000)})).status===204);
  if(deletion==="pending") throw Error("Deletion pending. Preserve synthetic fixture at "+root);
  rmSync(root,{recursive:true,force:true});
}

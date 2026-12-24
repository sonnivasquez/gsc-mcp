import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAccess } from "./access.mjs";

const team = "https://example.cloudflareaccess.com";
const location = host => team+"/cdn-cgi/access/login/"+host+"?redirect_url=%2Fdashboard&state=private";

test("anonymous preflight contacts only the two synthetic panels and never follows the challenge",async()=>{
  const calls=[];
  const result=await checkAccess(team,async (url,options)=>{
    calls.push({url,options});
    return Response.redirect(location(new URL(url).host),302);
  });
  assert.deepEqual(calls.map(c=>c.url),["https://telemetry.gscmcp.dev/dashboard","https://trial.gscmcp.dev/dashboard"]);
  for (const {options} of calls) {
    assert.equal(options.redirect,"manual");
    assert.equal(options.credentials,"omit");
    assert.equal(options.headers,undefined);
  }
  assert.deepEqual(result,calls.map(({url})=>({host:new URL(url).host,status:302,ok:true})));
});

test("preflight rejects missing, ambiguous or mismatched challenges without leaking redirects or errors",async()=>{
  let requests=0;
  for (const value of [undefined,"http://example.cloudflareaccess.com",team+".invalid",team+"/login"]) {
    await assert.rejects(checkAccess(value,()=>requests++));
  }
  assert.equal(requests,0);
  for (const respond of [
    ()=>new Response("private"),
    ()=>new Response(null,{status:302}),
    host=>Response.redirect(location(host).replace("example.","other.")),
    host=>Response.redirect(location(host).replace("dashboard","other")),
    host=>Response.redirect(location(host)+"&redirect_url=/other"),
    ()=>Response.redirect(location("other.invalid")),
    ()=>{throw Error("private")},
  ]) {
    const results=await checkAccess(team,url=>respond(new URL(url).host));
    assert.ok(results.every(r=>!r.ok));
    assert.doesNotMatch(JSON.stringify(results),/private|redirect_url|example\.cloudflareaccess/);
  }
});

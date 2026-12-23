import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { panelQuery, snapshot, verify } from "./archive.mjs";
import { archiveDrill } from "./archive-r2.mjs";
import { runtime } from "./runtime.mjs";

test("independent panel copies detect edits, truncation and replacement without accepting new fields",async t=>{
  const {audit,mf,panel}=await runtime();
  t.after(()=>mf.dispose());
  const dir=mkdtempSync(join(tmpdir(),"gsc-audit-"));
  t.after(async()=> (await import("node:fs/promises")).rm(dir,{recursive:true,force:true}));
  const file=join(dir,"start.json"), next=join(dir,"end.json");
  assert.equal((await panel()).status,200);
  const rows=(await audit.prepare(panelQuery).all()).results;
  const prior={file,...snapshot(rows.slice(0,1),file)};
  assert.equal(prior.incomplete,1);
  assert.equal(statSync(file).mode & 0o077,0);
  assert.throws(()=>snapshot(rows,file));
  assert.throws(()=>snapshot([],next,prior));
  assert.throws(()=>snapshot([rows[1]],next));
  assert.throws(()=>snapshot([...rows,rows[1]],next));
  assert.throws(()=>snapshot([{...rows[0],email:"owner@example.invalid"}],next));
  assert.throws(()=>snapshot([{...rows[0],session_ref:"invalid"}],next));
  const completed=snapshot(rows,next,prior);
  assert.equal(completed.incomplete,0);
  assert.deepEqual(verify(next,completed.digest).status,{views:1,incomplete:0,failed:0});
  writeFileSync(next,"{}");
  assert.throws(()=>verify(next,completed.digest));
});

const bucketStatus = {
  "dev-url get":"Public access via the r2.dev URL is disabled.",
  "domain list":"There are no custom domains connected to this bucket.",
  "info":JSON.stringify({name:"gsc-mcp-audit-vault",default_storage_class:"Standard"}),
  "lock list":"name: synthetic-protection\nenabled: Yes\nprefix: synthetic/\ncondition: after 1 day",
  "lifecycle list":"name: Default Multipart Abort Rule enabled: Yes prefix: (all prefixes) action: Abort incomplete multipart uploads after 7 days\n"+
    "name: synthetic-expiry enabled: Yes prefix: synthetic/ action: Expire objects after 7 days",
};
const setting = args => args[1]==="info" ? "info" : args.slice(1,-1).join(" ");

test("R2 rehearsal only uploads one locally generated view and detects replacement on a read-only retry", async t=>{
  const dir=mkdtempSync(join(tmpdir(),"gsc-receipt-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let bytes, key, writes=0, reads=0;
  function run(args,input) {
    if(args[0]==="bucket") return bucketStatus[setting(args)];
    if(args[1]==="put") {
      writes++;
      key=args[2];
      assert.deepEqual(args.slice(3),["--remote","--pipe","--content-type","application/json"]);
      bytes=input;
      return;
    }
    reads++;
    assert.deepEqual(args.slice(0,-1),["object","get",key,"--remote","--file"]);
    writeFileSync(args.at(-1),bytes);
  }
  const result=await archiveDrill(["--remote-synthetic"],dir,run);
  assert.equal(key,"gsc-mcp-audit-vault/synthetic/"+result.id+".json");
  assert.equal(JSON.parse(bytes).events.length,2);
  const receipt=join(dir,"r2-"+result.id+".sha256");
  assert.equal(statSync(receipt).mode & 0o077,0);
  const retry=["--verify",result.id];
  assert.deepEqual(await archiveDrill(retry,dir,run),result);
  bytes=Buffer.from("{}");
  await assert.rejects(archiveDrill(retry,dir,run));
  writeFileSync(receipt,"bad");
  await assert.rejects(archiveDrill(retry,dir,run));
  assert.equal(writes,1);
  assert.equal(reads,3);
});

test("R2 rehearsal rejects paths, extra arguments and unsafe bucket settings before upload",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"gsc-receipt-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let calls=0;
  for (const args of [[],["--remote-synthetic","dump.json"],["--verify","../other"]]) {
    await assert.rejects(archiveDrill(args,dir,()=>calls++));
  }
  assert.equal(calls,0);
  const result=await archiveDrill(["--check"],dir,args=>{
    assert.equal(args[0],"bucket");
    return bucketStatus[setting(args)];
  });
  assert.equal(result.lockDays,1);
  assert.equal(result.expiryDays,7);
  for (const field of Object.keys(bucketStatus)) {
    await assert.rejects(archiveDrill(["--remote-synthetic"],dir,args=>{
      if(args[0]!=="bucket") calls++;
      const name=setting(args);
      return name===field ? "{}" : bucketStatus[name];
    }),/Unsafe archive/);
  }
  assert.equal(calls,0);
  assert.deepEqual(readdirSync(dir),[]);
});

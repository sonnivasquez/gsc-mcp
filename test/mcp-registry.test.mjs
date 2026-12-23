import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkRegistry } from "../scripts/check-mcp-registry.mjs";

const json = file => JSON.parse(readFileSync(new URL("../"+file, import.meta.url), "utf8"));
const pkg = json("package.json");
const server = json("server.json");
const meta = {status:"active", isLatest:true};
const listing = (entry=server, official=meta) => ({server:entry,_meta:{"io.modelcontextprotocol.registry/official":official}});
const reply = (...values) => async () => Response.json(values.shift());

test("npm and both official Registry URLs must match the release", async () => {
  const urls = [];
  await checkRegistry(pkg,server,async url=>{
    urls.push(url);
    return Response.json(urls.length===1 ? pkg : listing());
  });
  const base="https://registry.modelcontextprotocol.io/v0.1/servers/io.github.sonnivasquez%2Fgsc-mcp/versions/";
  assert.deepEqual(urls,["https://registry.npmjs.org/%40sonnivasquez%2Fgsc-mcp/latest",base+"latest",base+pkg.version]);
});

test("reject mismatches, stale versions, missing metadata and unavailable registries", async () => {
  await assert.rejects(checkRegistry(pkg,server,reply({...pkg,mcpName:"wrong"})),/mcpName/);
  await assert.rejects(checkRegistry(pkg,server,reply(pkg,listing({...server,version:"1.1.0"}))),/1\.1\.0/);
  const wrong = {...server,packages:[{...server.packages[0],version:"1.1.0"}]};
  await assert.rejects(checkRegistry(pkg,wrong,reply()),/npm version/);
  await assert.rejects(checkRegistry(pkg,server,reply(pkg,listing(),listing(wrong))),/npm version/);
  for (const bad of [null,{...meta,status:"deprecated"},{...meta,isLatest:false}]) {
    await assert.rejects(checkRegistry(pkg,server,reply(pkg,listing(server,bad))),/listing/);
  }
  await assert.rejects(checkRegistry(pkg,server,async()=>new Response(null,{status:503})),/503/);
});

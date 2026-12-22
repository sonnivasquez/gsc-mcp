// Run only as an isolated child of scripts/rehearse-1.4.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const home = process.env.HOME;
assert.ok(home && home.includes("gsc-rehearsal-") && process.cwd().includes("gsc-rehearsal-"));
const step = process.argv[2];
const load = createRequire(join(process.cwd(),"package.json"));
const {dataDir,loadProfile} = load("./dist/profiles.js");
const oauth = load("./dist/oauth.js");
const {HistoryStore} = load("./dist/audits/history.js");
const {exportDataset} = load("./dist/gsc/export.js");
const dir = dataDir();
assert.ok(dir===join(home,".gsc-mcp") || dir===join(home,"custom data"));
const file = join(dir,".gsc-telemetry.json");
const site = "https://example.com/";
const profile = join(dir,"profiles","work.json");
const history = new HistoryStore("work", site, dir);
const snapshot = join(home,"state.json");
const copy = join(home,"preference");
const read = path => readFileSync(path,"utf8");
const version = load("./dist/version.js").CLI_VERSION;
assert.equal(version,load("./package.json").version);
if (step==="no-offer") {
  const prefs = load("./dist/telemetry/preferences.js");
  for (const explicit of [false,true]) {
    assert.equal(await prefs.requestConsent(explicit,"es",async()=>assert.fail("unexpected offer")),false);
  }
  assert.ok(!existsSync(file));
} else if (step==="seed") {
  assert.ok(!existsSync(file));
  mkdirSync(join(dir,"profiles"), {recursive:true});
  writeFileSync(profile,JSON.stringify({version:1,allowedSites:[site]}));
  oauth.saveCachedToken({access_token:"synthetic",refresh_token:"synthetic-refresh",expiry_date:Date.now()+3600000,
    scope:oauth.scopesForTier("readonly")[0],gsc_client_id:oauth.getOAuthConfig().clientId});
  const record = await history.record({date:"2026-12-01",label:"Synthetic",description:"",urls:[site+"a"]});
  const output = exportDataset(dir,"initial","csv",["q"],[{q:"sample"}],{});
  writeFileSync(snapshot,JSON.stringify({record,files:[profile,oauth.cachedTokenPath(),output.path].map(path=>[path,read(path)])}));
  assert.ok(!existsSync(file));
} else {
  const state = JSON.parse(read(snapshot));
  for (const [path,bytes] of state.files) assert.equal(read(path),bytes);
  assert.deepEqual(loadProfile("work").allowedSites,[site]);
  assert.equal(oauth.loadCachedToken().access_token,"synthetic");
  assert.deepEqual(await history.list(),[state.record]);
  const output = exportDataset(dir,step,"csv",["q"],[{q:"sample"}],{});
  assert.equal(read(output.path),state.files[2][1]);
  if (step==="rollback" || step==="revert") {
    assert.equal(version,"1.3.2");
  } else {
    assert.equal(version,"1.4.0");
    const prefs = load("./dist/telemetry/preferences.js");
    if (step==="release") {
      assert.deepEqual(await prefs.telemetryStatus(),{consent:false,blocked:true,pending:false});
      assert.equal(await prefs.requestConsent(false,"es",async()=>assert.fail("unexpected offer")),false);
    } else if (step==="upgrade") {
      assert.equal((await prefs.telemetryStatus()).consent,false);
      assert.ok(!existsSync(file));
      assert.equal(await prefs.requestConsent(false,"es",async()=>true),true);
      writeFileSync(copy,read(file));
    } else if (step==="blocked") {
      assert.equal(prefs.sessionIdentity(),undefined);
      assert.equal((await prefs.telemetryStatus()).blocked,true);
      await prefs.disableTelemetry();
      assert.equal(await prefs.requestConsent(true,"es",async()=>assert.fail("unexpected offer")),false);
      assert.equal((await prefs.telemetryStatus()).consent,false);
      // Restore the isolated consent fixture to exercise rollback with a pre-existing ID.
      writeFileSync(file,read(copy));
    } else {
      assert.equal(prefs.sessionIdentity(),JSON.parse(read(copy)).active.installation_id);
    }
  }
  if (step==="release" || step==="revert") assert.ok(!existsSync(file));
  else assert.equal(read(file),read(copy));
}

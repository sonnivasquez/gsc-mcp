import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const secret = () => randomBytes(32).toString("hex");
export const derive = key => createHash("sha256").update("gsc-mcp/installation/v1\0")
  .update(Buffer.from(key, "hex")).digest("hex");
export const day = "2026-12-20";
export const url = "https://local.invalid";

export async function applyStatistics(db,name) {
  const ddl=readFileSync(new URL("../migrations/"+name+".sql",import.meta.url),"utf8");
  const i=ddl.indexOf("CREATE TRIGGER");
  const statements=ddl.slice(0,i).replace(/^--.*$/gm,"").split(";").filter(s=>s.trim());
  await db.batch([...statements,ddl.slice(i)].map(sql=>db.prepare(sql)));
}

export const choice = {notice:6, language:"en", action:"opt_in", accepted_day:"2026-12-01"};

export async function applyConsent(db) {
  const [schema,...triggers]=readFileSync(new URL("../migrations/0004_consent.sql",import.meta.url),"utf8")
    .split("-- statement");
  const statements=schema.replace(/^--.*$/gm,"").split(";").filter(s=>s.trim());
  await db.batch([...statements,...triggers].map(s=>db.prepare(s)));
}

export async function applyDelivery(db) {
  const [schema,...triggers]=readFileSync(new URL("../migrations/0003_delivery.sql",import.meta.url),"utf8")
    .split("-- statement");
  await db.batch([...schema.split(";").filter(s=>s.trim()),...triggers].map(s=>db.prepare(s)));
}

// Compile the actual Worker. The fixed clock and D1 row counters exist only
// in this local harness and are never bundled by Wrangler.
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import app from "./src/worker.ts";
    import closed from "./src/closed.ts";
    import intake from "./src/intake.ts";
    import pilot, { Expiry } from "./src/pilot.ts";
    import volunteers from "./src/volunteers.ts";
    import rehearsal from "./src/rehearsal.ts";
    export { Expiry };
    export default {
      async fetch(req, env, ctx) {
        const testEnv = { ...env };
        let reads=0, writes=0;
        let countryReads=0;
        if(env.TEST_COUNTRY_READS) {
          const cf=req.cf;
          Object.defineProperty(req,"cf",{value:{get country(){ countryReads++; return cf?.country; }}});
        }
        if (env.TEST_EXPIRY_FAILURE) {
          let calls=0;
          testEnv.EXPIRY={ getByName() {
            return { async status() {
              calls++;
              if(calls>1) return {recovered:true};
              throw Object.assign(new Error("PRIVATE"),{
                retryable:env.TEST_EXPIRY_FAILURE!=="terminal",
                overloaded:env.TEST_EXPIRY_FAILURE==="busy",
              });
            }};
          }};
        }
        const counted = db => ({
          prepare: sql => db.prepare(sql),
          async batch(statements) {
            const records = await db.batch(statements);
            for (const {meta} of records) { reads+=meta.rows_read; writes+=meta.rows_written; }
            return records;
          }
        });
        testEnv.DB = counted(env.DB);
        if (env.ERASURE_LEDGER) testEnv.ERASURE_LEDGER = counted(env.ERASURE_LEDGER);
        let response;
        if (env.TEST_CLOSED) {
          return closed.fetch(req,testEnv,ctx);
        }
        if (env.TEST_CAPACITY && new URL(req.url).pathname === "/_test/purge") {
          await app.scheduled({}, testEnv, ctx);
          response = new Response(null, {status:204});
        } else {
          const handler = env.TEST_INTAKE ? intake : env.TEST_REHEARSAL ? rehearsal : env.TEST_PILOT ? pilot : env.TEST_TRIAL ? volunteers : app;
          response = await handler.fetch(req,testEnv,ctx);
        }
        response.headers.set("x-test-rows",reads+","+writes);
        if(env.TEST_COUNTRY_READS) response.headers.set("x-test-country-reads",String(countryReads));
        return response;
      },
      scheduled(controller, env, ctx) {
        return (env.TEST_CLOSED ? closed : env.TEST_INTAKE ? intake : env.TEST_TRIAL ? volunteers : app).scheduled(controller, env, ctx);
      }
    };
  ` },
  format: "esm", bundle: true, write: false, platform: "browser", external:["cloudflare:workers"],
  define: { "Date.now": "testClock" },
  banner: { js: 'function testClock(){return Date.parse("'+day+'T12:00:00Z")}' },
});

// A fake Access issuer never leaves the test process. Use the actual JWT
// validation code even for local dashboards, demo generation and capacity tests.
const issuer = "https://fixture.cloudflareaccess.com";
const audience = secret();
const owner = "owner@example.invalid";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = await exportJWK(publicKey);
async function localIssuer(req) {
  if (req.url !== issuer + "/cdn-cgi/access/certs") throw Error("Unexpected outbound request");
  return Response.json({keys:[{ ...jwk, kid:"local" }]});
}

export async function runtime(overrides = {}, throttle = 1000, outboundService) {
  const bindings = { INGEST:"on", DAILY_LIMIT:"10000", KEYRING:"v1:"+secret(),
    ACCESS_ISSUER:issuer, ACCESS_EMAIL:owner, ACCESS_AUD:audience,
    VERSIONS:"1.3.2,1.4.0", ...overrides };
  const instant = () => bindings.INSTANT ?? (bindings.CLOCK??day)+"T12:00:00Z";
  const general = !bindings.TEST_CLOSED && !bindings.TEST_TRIAL && !bindings.TEST_REHEARSAL && !bindings.TEST_PILOT;
  const withLedger = general || bindings.TEST_CLOSED;
  const options = () => ({
    modules:true, script:bundle.outputFiles[0].text.replace(day+"T12:00:00Z",instant()), compatibilityDate:"2026-10-01",
    d1Databases:withLedger ? ["DB","PANEL_AUDIT","ERASURE_LEDGER"] : ["DB","PANEL_AUDIT"],
    cf:false, bindings, outboundService:outboundService ?? localIssuer,
    durableObjects:{EXPIRY:{className:"Expiry",useSQLite:true}},
    ratelimits:{ LIMITER:{ namespace_id:"1401", simple:{ limit:throttle, period:60 } } },
  });
  const mf = new Miniflare(convertV4MiniflareOptions(options()));
  try {
    let db = await mf.getD1Database("DB");
    await applyStatistics(db,"0001_local");
    if(!bindings.TEST_OLD_SCHEMA) await applyStatistics(db,"0002_first_country");
    let ledger;
    if (general && !bindings.TEST_OLD_SCHEMA) {
      await applyDelivery(db);
      if (!bindings.TEST_NO_CONSENT_MIGRATION) await applyConsent(db);
    }
    if ((general && !bindings.TEST_OLD_SCHEMA) || bindings.TEST_CLOSED) {
      ledger=await mf.getD1Database("ERASURE_LEDGER");
      const sql=readFileSync(new URL("../ledger-migrations/0001_erasure.sql",import.meta.url),"utf8");
      await ledger.batch(sql.split(";").filter(s=>s.trim()).map(s=>ledger.prepare(s)));
    }
    async function syncClock() {
      if (bindings.TEST_TRIAL && !bindings.REAL_DB_CLOCK) {
        await db.prepare("UPDATE fixture_clock SET t=?").bind(Math.floor(Date.parse(instant())/1000)).run();
      }
    }
    if (bindings.TEST_TRIAL) {
      let sql = readFileSync(new URL("../volunteers.sql",import.meta.url),"utf8").replace(/^--.*$/gm,"");
      if (!bindings.REAL_DB_CLOCK) {
        await db.prepare("CREATE TABLE fixture_clock AS SELECT 0 AS t").run();
        await syncClock();
        sql = sql.replaceAll("unixepoch()", "(SELECT t FROM fixture_clock)");
      }
      const trigger = sql.indexOf("CREATE TRIGGER");
      const schema = sql.slice(0,trigger).split(";").filter(s=>s.trim());
      await db.batch([...schema,sql.slice(trigger)].map(statement=>db.prepare(statement)));
    }
    let audit = await mf.getD1Database("PANEL_AUDIT");
    await audit.prepare(readFileSync(new URL("../panel-migrations/0001_panel.sql",import.meta.url),"utf8")).run();
    await audit.prepare(readFileSync(new URL("../panel-migrations/0002_retention.sql",import.meta.url),"utf8")).run();
    const integrity=readFileSync(new URL("../panel-migrations/0003_panel_integrity.sql",import.meta.url),"utf8");
    await audit.batch(integrity.split("-- statement").map(sql=>audit.prepare(sql)));
    async function panel(session="fixture") {
      const isolated = bindings.TEST_TRIAL || bindings.TEST_REHEARSAL || bindings.TEST_PILOT;
      const token = await new SignJWT({type:"app", sub:"fixture", email:owner, iss:issuer, aud:[audience], jti:session})
        .setIssuedAt().setExpirationTime("5m").setProtectedHeader({alg:"RS256",kid:"local"}).sign(privateKey);
      return mf.dispatchFetch(url+"/dashboard",{
        headers:isolated ? {} : {"Cf-Access-Jwt-Assertion":token},
      });
    }
    const send = (path, body, country="PE", headers={}) => mf.dispatchFetch(url+path,{
      method:"POST", body:typeof body==="string"?body:JSON.stringify(body),
      headers:{"Content-Type":"application/json",...headers}, cf:{ country },
    });
    return { db: { prepare: sql => db.prepare(sql), batch: list => db.batch(list) }, mf, send, panel,
      audit: { prepare: sql => audit.prepare(sql) },
      ledger: ledger && { prepare: sql => ledger.prepare(sql) },
      change: async patch => {
        Object.assign(bindings,patch);
        await mf.setOptions(convertV4MiniflareOptions(options()));
        db = await mf.getD1Database('DB');
        audit = await mf.getD1Database('PANEL_AUDIT');
        if (ledger) ledger = await mf.getD1Database('ERASURE_LEDGER');
        await syncClock();
      },
    };
  } catch(error) { await mf.dispose(); throw error; }
}

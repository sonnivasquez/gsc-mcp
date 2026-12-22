import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const secret = () => randomBytes(32).toString("hex");
export const derive = key => createHash("sha256").update("gsc-mcp/installation/v1\0")
  .update(Buffer.from(key, "hex")).digest("hex");
export const day = "2026-12-20";
export const url = "https://local.invalid";

// Compile the actual Worker. The fixed clock and D1 row counters exist only
// in this local harness and are never bundled by Wrangler.
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import app from "./src/worker.ts";
    import pilot, { Expiry } from "./src/pilot.ts";
    export { Expiry };
    export default {
      async fetch(req, env, ctx) {
        const testEnv = { ...env };
        let reads=0, writes=0;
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
        testEnv.DB = {
          prepare: sql => env.DB.prepare(sql),
          async batch(statements) {
            const records = await env.DB.batch(statements);
            for (const {meta} of records) { reads+=meta.rows_read; writes+=meta.rows_written; }
            return records;
          }
        };
        let response;
        if (env.TEST_CAPACITY && new URL(req.url).pathname === "/_test/purge") {
          await app.scheduled({}, testEnv, ctx);
          response = new Response(null, {status:204});
        } else {
          response = await (env.TEST_PILOT ? pilot : app).fetch(req,testEnv,ctx);
        }
        response.headers.set("x-test-rows",reads+","+writes);
        return response;
      },
      scheduled: app.scheduled
    };
  ` },
  format: "esm", bundle: true, write: false, platform: "browser", external:["cloudflare:workers"],
  define: { "Date.now": "testClock" },
  banner: { js: 'function testClock(){return Date.parse("'+day+'T12:00:00Z")}' },
});

export async function runtime(overrides = {}, throttle = 1000, outboundService) {
  const bindings = { INGEST:"on", DAILY_LIMIT:"10000", KEYRING:"v1:"+secret(), PANEL_PASSWORD:secret(),
    VERSIONS:"1.3.2,1.4.0", ...overrides };
  const options = () => ({
    modules:true, script:bundle.outputFiles[0].text.replace(day+"T12:00:00Z",(bindings.CLOCK??day)+"T12:00:00Z"), compatibilityDate:"2026-10-01",
    d1Databases:["DB"], cf:false, bindings, outboundService,
    durableObjects:{EXPIRY:{className:"Expiry",useSQLite:true}},
    ratelimits:{ LIMITER:{ namespace_id:"1401", simple:{ limit:throttle, period:60 } } },
  });
  const mf = new Miniflare(convertV4MiniflareOptions(options()));
  try {
    let db = await mf.getD1Database("DB");
    const ddl = readFileSync(new URL("../migrations/0001_local.sql",import.meta.url),"utf8");
    const i = ddl.indexOf("CREATE TRIGGER");
    const statements = ddl.slice(0,i).replace(/^--.*$/gm,"").split(";").filter(s=>s.trim());
    await db.batch([...statements, ddl.slice(i)].map(sql => db.prepare(sql)));
    const auth = "Basic "+Buffer.from("panel:"+bindings.PANEL_PASSWORD).toString("base64");
    const send = (path, body, country="PE", headers={}) => mf.dispatchFetch(url+path,{
      method:"POST", body:typeof body==="string"?body:JSON.stringify(body),
      headers:{"Content-Type":"application/json",...headers}, cf:{ country },
    });
    return { db: { prepare: sql => db.prepare(sql), batch: list => db.batch(list) }, mf, send, auth,
      panel: () => mf.dispatchFetch(url+"/dashboard",{headers:{authorization:auth}}),
      change: async patch => {
        Object.assign(bindings,patch);
        await mf.setOptions(convertV4MiniflareOptions(options()));
        db = await mf.getD1Database('DB');
      },
    };
  } catch(error) { await mf.dispose(); throw error; }
}

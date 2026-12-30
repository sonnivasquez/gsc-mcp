// Manual drill only. No input file, remote panel query, destination or arbitrary key.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { synthetic, verify } from "./archive.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const bucket = "gsc-mcp-audit-vault";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function requireSafe(ok) {
  if (!ok) throw Error("Unsafe archive operation");
}

function wrangler(args, input) {
  const config = JSON.parse(readFileSync(join(root,"wrangler.production.jsonc"),"utf8"));
  requireSafe(config.name==="gsc-telemetry-production" && /^[a-f0-9]{32}$/.test(config.account_id) &&
    (!process.env.CLOUDFLARE_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID===config.account_id));
  return execFileSync(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "r2", ...args, "--jurisdiction", "eu",
    "--config", "wrangler.production.jsonc",
  ], {cwd:root, input, encoding:"utf8", timeout:45_000, stdio:["pipe","pipe","pipe"],
    env:{...process.env, CLOUDFLARE_ACCOUNT_ID:config.account_id, CI:"true", NO_COLOR:"1",
      WRANGLER_WRITE_LOGS:"false", WRANGLER_SEND_METRICS:"false"}});
}

// Fail closed if the pinned Wrangler output or the rehearsal rules change.
function preflight(run) {
  const read = (...args) => run(["bucket",...args,bucket]).trim().replace(/\s+/g," ");
  requireSafe(read("dev-url","get").endsWith("Public access via the r2.dev URL is disabled."));
  requireSafe(read("domain","list").endsWith("There are no custom domains connected to this bucket."));
  const info = JSON.parse(run(["bucket","info",bucket,"--json"]));
  requireSafe(info.name===bucket && info.default_storage_class==="Standard");
  const lock = read("lock","list").split("name: ").slice(1);
  const expiry = read("lifecycle","list").split("name: ").slice(1);
  requireSafe(lock.length===1 && lock[0]==="synthetic-protection enabled: Yes prefix: synthetic/ condition: after 1 day");
  requireSafe(expiry.length===2 && expiry.some(rule=>rule.trim()===
    "Default Multipart Abort Rule enabled: Yes prefix: (all prefixes) action: Abort incomplete multipart uploads after 7 days") &&
    expiry.some(rule=>rule.trim()==="synthetic-expiry enabled: Yes prefix: synthetic/ action: Expire objects after 7 days"));
}

export async function archiveDrill(args, directory, run) {
  if (args.length===1 && args[0]==="--check") {
    preflight(run);
    return {bucket,jurisdiction:"eu",access:"private",storage:"Standard",lockDays:1,expiryDays:7,prefix:"synthetic/"};
  }
  const create = args.length===1 && args[0]==="--remote-synthetic";
  requireSafe(create || (args.length===2 && args[0]==="--verify" && uuid.test(args[1])));
  const id = create ? randomUUID() : args[1];
  const object = bucket+"/synthetic/"+id+".json";
  const receipt = join(directory,"r2-"+id+".sha256");
  if (create) preflight(run);
  const scratch = mkdtempSync(join(tmpdir(),"gsc-evidence-"));
  try {
    if (create) {
      const source = join(scratch,"sample.json");
      const sample = await synthetic(source);
      requireSafe(sample.views===1 && !sample.incomplete && !sample.failed);
      const bytes = readFileSync(source);
      requireSafe(bytes.length<=4096);
      // Save the independent witness before any upload. Never retry PUT on failure.
      mkdirSync(directory,{recursive:true,mode:0o700});
      writeFileSync(receipt,sample.digest+"\n",{flag:"wx",mode:0o600});
      run(["object","put",object,"--remote","--pipe","--content-type","application/json"],bytes);
    }
    const digest = readFileSync(receipt,"utf8").trim();
    requireSafe(/^[a-f0-9]{64}$/.test(digest));
    const copy = join(scratch,"copy.json");
    run(["object","get",object,"--remote","--file",copy]);
    const {status} = verify(copy,digest);
    requireSafe(status.views===1 && !status.incomplete && !status.failed);
    return {id,digest,...status};
  } finally {
    rmSync(scratch,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await archiveDrill(process.argv.slice(2),join(root,".local"),wrangler)));
  } catch {
    console.error("R2 rehearsal failed. Check private EU bucket rules and .local receipts before retrying. Use --verify UUID for read-only retrieval.");
    process.exitCode=2;
  }
}

// Export only panel evidence. The operator retains the printed digest in
// independent custody. This tool never contacts a storage provider.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const maxEvents = 10000;
export const panelQuery = `SELECT view_id,at_utc,actor,action,result,session_ref
  FROM panel_events ORDER BY view_id,result LIMIT ${maxEvents + 1}`;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
function requireEvidence(condition) {
  if (!condition) throw Error("Invalid or incomplete archive");
}

function validate(events) {
  requireEvidence(Array.isArray(events) && events.length <= maxEvents);
  const starts = new Map();
  const ends = new Set();
  let failed = 0;
  for (const row of events) {
    const {view_id, at_utc, actor, action, result, session_ref} = row;
    requireEvidence(Object.keys(row).length === 6 && Object.values(row).every(v=>typeof v==="string") &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(view_id) &&
      /^[0-9a-f]{32}$/.test(session_ref) && actor==="owner" && action==="dashboard.read" &&
      Number.isFinite(Date.parse(at_utc)) && new Date(at_utc).toISOString()===at_utc);
    if (result==="authorized") {
      requireEvidence(!starts.has(view_id));
      starts.set(view_id,row);
    } else {
      const start = starts.get(view_id);
      requireEvidence((result==="rendered" || result==="failed") && !ends.has(view_id) &&
        start?.session_ref===session_ref && start.at_utc<=at_utc);
      ends.add(view_id);
      if (result==="failed") failed++;
    }
  }
  return { views:starts.size, incomplete:starts.size-ends.size, failed };
}

export function verify(file, expected) {
  const bytes = readFileSync(file);
  requireEvidence(digest(bytes)===expected);
  const data = JSON.parse(bytes);
  requireEvidence(data.schema===1 && data.kind==="synthetic-panel");
  return {events:data.events, status:validate(data.events)};
}

// A later full snapshot must retain each previously witnessed event, even
// when new events sort ahead of it. Never replace an existing evidence file.
export function snapshot(events, file, prior) {
  validate(events);
  if (prior) {
    const previous = verify(prior.file, prior.digest);
    const current = new Set(events.map(row=>JSON.stringify(row)));
    requireEvidence(previous.events.every(row=>current.has(JSON.stringify(row))));
  }
  const bytes = JSON.stringify({schema:1,kind:"synthetic-panel",captured:new Date().toISOString(),
    previous:prior?.digest ?? null,events})+"\n";
  const hash = digest(bytes);
  writeFileSync(file,bytes,{flag:"wx",mode:0o600});
  return {digest:hash,...verify(file,hash).status};
}

export async function synthetic(file) {
  const {runtime} = await import("./runtime.mjs");
  const {panel,audit,mf} = await runtime();
  try {
    const response = await panel();
    requireEvidence(response.status===200);
    await response.body.cancel();
    return snapshot((await audit.prepare(panelQuery).all()).results,file);
  } finally { await mf.dispose(); }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const [mode,file,expected,...extra] = process.argv.slice(2);
    requireEvidence(file && !extra.length);
    let result;
    if (mode==="--synthetic" && !expected) result=await synthetic(file);
    else if (mode==="--verify" && expected) result=verify(file,expected).status;
    else throw Error();
    console.log(JSON.stringify(result));
    if (result.incomplete || result.failed) process.exitCode=1;
  } catch {
    console.error("Archive unavailable, invalid or already present. Check private storage and the independent digest.");
    process.exitCode=2;
  }
}

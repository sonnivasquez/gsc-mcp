import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, statSync, readFileSync, writeFileSync, rmSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { CLI_TEST_TIMEOUT_MS, observeChild, stopChild } from "./helpers/subprocess.mjs";
import {
  NOTICE, accessKeys, localReceipt, requestConsent, sessionIdentity, withConsent, disableTelemetry, deleteTelemetry, resetTelemetry, telemetryStatus,
} from "../dist/telemetry/preferences.js";

const blocks = { GSC_TELEMETRY: "0", GSC_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1", OTEL_SDK_DISABLED: "TRUE", CI: "1" };
const yes = async () => true;
const unexpected = () => assert.fail("unexpected prompt");
const enable = () => requestConsent(true, "en", yes);
const stateFile = () => join(process.env.GSC_DATA_DIR, ".gsc-telemetry.json");
const state = () => JSON.parse(readFileSync(stateFile(), "utf8"));
const derive = (scope, key) => createHash("sha256").update("gsc-mcp/" + scope + "\0")
  .update(Buffer.from(key, "hex")).digest("hex");
function earlierTrial(notice) {
  const old = state();
  old.active.notice = notice;
  old.active.installation_id = derive("installation/v1", old.active.secret);
  return old;
}

function isolated(name, run) {
  test(name, { timeout: CLI_TEST_TIMEOUT_MS }, async () => {
    const home = mkdtempSync(join(tmpdir(), "gsc-consent-"));
    const saved = { ...process.env };
    for (const key of Object.keys(blocks)) delete process.env[key];
    process.env.GSC_DATA_DIR = join(home, "data");
    try {
      await run(home);
    } finally {
      for (const key of [...Object.keys(blocks), "GSC_DATA_DIR"]) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
}

isolated("one private ID per directory, generated only after explicit acceptance", async home => {
  process.env.GSC_TELEMETRY = "1";
  assert.equal(sessionIdentity(), undefined);
  assert.equal(existsSync(stateFile()), false);
  await requestConsent(false, "es", async () => {
    assert.deepEqual(state(), { schema: 1, revision: 1, active: null, retired: [] });
    return true;
  });
  const id = sessionIdentity();
  const { secret, locale, notice } = state().active;
  assert.equal(locale, "es");
  assert.equal(notice, NOTICE);
  assert.match(secret, /^[a-f0-9]{64}$/);
  assert.equal(id, derive("installation/v2", derive("access/v1", secret)));
  assert.deepEqual(accessKeys(), { keys: [], legacy: false });
  if (process.platform !== "win32") {
    assert.equal(statSync(process.env.GSC_DATA_DIR).mode & 0o777, 0o700);
    assert.equal(statSync(stateFile()).mode & 0o777, 0o600);
  }
  await requestConsent(false, "en", unexpected);
  await requestConsent(true, "en", unexpected);
  assert.equal(sessionIdentity(), id);
  process.env.GSC_DATA_DIR = join(home, "second");
  assert.equal(sessionIdentity(), undefined);
  await enable();
  assert.notEqual(sessionIdentity(), id);
});

isolated("silent rejection, interruption and withdrawal override automatic or stale prompts", async () => {
  await assert.rejects(requestConsent(false, "en", async () => { throw Error("closed"); }));
  await requestConsent(false, "es", unexpected);
  assert.equal(state().active, null);
  await requestConsent(true, "en", async () => {
    await disableTelemetry();
    return true;
  });
  assert.equal(sessionIdentity(), undefined);
  process.env.GSC_TELEMETRY = "1";
  await requestConsent(false, "en", unexpected);
  await enable();
  assert.ok(sessionIdentity());
  await disableTelemetry();
  assert.deepEqual(state().retired, []);
});

isolated("exclusions prevent enrollment and block existing sessions without rewriting consent", async () => {
  for (const [key, value] of Object.entries(blocks)) {
    process.env[key] = value;
    await requestConsent(true, "en", unexpected);
    delete process.env[key];
  }
  assert.equal(existsSync(stateFile()), false);
  await enable();
  const id = sessionIdentity();
  for (const [key, value] of Object.entries(blocks)) {
    process.env[key] = value;
    assert.equal(sessionIdentity(), undefined);
    assert.equal(await withConsent(id, yes), false);
    assert.deepEqual(await telemetryStatus(), { consent: true, blocked: true, pending: false,
      receipt: { notice: NOTICE, locale: "en", acceptedAt: new Date(state().active.acceptedAt).toISOString() } });
    delete process.env[key];
  }
  assert.equal(state().active.lastAttempt, undefined);
  assert.equal(sessionIdentity(), id);
});

isolated("corrupt state, loose permissions and unresolved locks fail closed", async () => {
  await enable();
  const file = stateFile();
  const original = state();
  mkdirSync(file + ".lock");
  assert.equal(sessionIdentity(), undefined);
  rmSync(file + ".lock", { recursive: true });
  if (process.platform !== "win32") {
    chmodSync(file, 0o644);
    assert.equal(sessionIdentity(), undefined);
    chmodSync(file, 0o600);
  }
  for (const patch of [{ installation_id: "a".repeat(64) }, { notice: 99 }, { locale: "?" }, { arbitrary: true }]) {
    writeFileSync(file, JSON.stringify({ ...original, active: { ...original.active, ...patch } }));
    assert.equal(sessionIdentity(), undefined);
    await assert.rejects(enable());
  }
  writeFileSync(file, "{");
  await assert.rejects(telemetryStatus());
  await resetTelemetry();
  await requestConsent(false, "en", unexpected);
  assert.equal(sessionIdentity(), undefined);
});

isolated("withdrawal rotates identity, manual deletion retries only unconfirmed keys and never sends IDs", async () => {
  await enable();
  const oldId = sessionIdentity();
  const first = state().active.secret;
  assert.equal(await withConsent(oldId, yes), true);
  await disableTelemetry();
  assert.equal(state().retired[0].secret, first);
  assert.deepEqual(accessKeys().keys, [derive("access/v1", first)]);
  assert.equal((await telemetryStatus()).pending, false);
  await enable();
  const second = state().active.secret;
  assert.notEqual(oldId, sessionIdentity());
  assert.equal(await withConsent(oldId, yes), false);
  assert.equal(await withConsent(sessionIdentity(), yes), true);
  assert.deepEqual(accessKeys().keys, [derive("access/v1", second), derive("access/v1", first)]);
  const sent = [];
  assert.equal(await deleteTelemetry(async proof => {
    sent.push(proof);
    if (proof.deletion_secret === second) throw Error("offline");
    return true;
  }), "pending");
  assert.equal(sessionIdentity(), undefined);
  assert.deepEqual(sent, [{ deletion_secret: first, id_version: 2 }, { deletion_secret: second, id_version: 2 }]);
  assert.equal((await telemetryStatus()).pending, true);
  assert.deepEqual(state().retired.map(x => x.secret), [second]);
  assert.deepEqual(accessKeys().keys, [derive("access/v1", second)]);
  process.env.DO_NOT_TRACK = "1";
  assert.equal(await deleteTelemetry(yes), "pending");
  delete process.env.DO_NOT_TRACK;
  assert.equal(await deleteTelemetry(), "pending");
  assert.equal(await deleteTelemetry(yes), "deleted");
  assert.equal(await deleteTelemetry(yes), "none");
  assert.deepEqual(state().retired, []);
});

isolated("read and delete capabilities expire 90 days after the last attempt, even if pending", async () => {
  await enable();
  await withConsent(sessionIdentity(), yes);
  const last = state().active.lastAttempt;
  await deleteTelemetry();
  assert.equal(state().retired[0].expiresAt, last + 90 * 86400000);
  const original = Date.now;
  try {
    Date.now = () => last + 90 * 86400000;
    assert.deepEqual(accessKeys().keys, []);
    assert.equal((await telemetryStatus()).pending, false);
    assert.deepEqual(state().retired, []);
  } finally { Date.now = original; }
});

isolated("two processes share one prompt and identity, then stop in-flight and future work on withdrawal", async home => {
  const program = `
    const p = require("./dist/telemetry/preferences.js");
    const fs = require("node:fs");
    const wait = require("node:timers/promises").setTimeout;
    const signal = name => fs.writeFileSync(process.env.PREFIX + name, "");
    const until = async path => { while (!fs.existsSync(path)) await wait(10); };
    (async () => {
      await p.requestConsent(false, "es", async () => {
        signal("asked");
        return true;
      });
      let id;
      while (!(id = p.sessionIdentity())) await wait(10);
      signal("ready");
      await until(process.env.PREFIX + "go");
      await p.withConsent(id, signalAbort => new Promise(resolve => {
        const timeout = setTimeout(() => resolve(false), 15000);
        signalAbort.addEventListener("abort", () => {
          clearTimeout(timeout);
          signal("cancelled");
          resolve(false);
        });
        signal("started");
      }));
      await until(process.env.PREFIX + "verify");
      if (!p.sessionIdentity() && !await p.withConsent(id, async () => true)) signal("off");
    })();
  `;
  const paths = ["a", "b"].map(name => join(home, name));
  const children = paths.map(PREFIX => observeChild(spawn("node", ["-e", program], {
    env: { ...process.env, PREFIX }, stdio: ["ignore", "ignore", "inherit"],
  })));
  async function until(path) {
    for (let i = 0; i < 600; i++) {
      if (existsSync(path)) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail("timed out waiting for " + path);
  }
  try {
    await Promise.all(paths.map(path => until(path + "ready")));
    assert.equal(paths.filter(path => existsSync(path + "asked")).length, 1);
    for (const path of paths) {
      writeFileSync(path + "go", "");
      await until(path + "started");
    }
    await disableTelemetry();
    for (const path of paths) writeFileSync(path + "verify", "");
    await Promise.all(children.map(child => child.close));
    for (const path of paths) {
      assert.ok(existsSync(path + "cancelled"));
      assert.ok(existsSync(path + "off"));
    }
  } finally {
    await Promise.all(children.map(child => stopChild(child)));
  }
});

const { startSession } = await import("../dist/telemetry/session.js");
const { reserveCounts } = await import("../dist/telemetry/preferences.js");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await sleep(10);
  }
  assert.fail("session did not settle");
}

isolated("simultaneous connections reserve one set of periods across processes", async () => {
  await enable();
  const program = `
    const p = require("./dist/telemetry/preferences.js");
    const id = process.env.SYNTHETIC;
    p.reserveCounts(id, {
      connected: true, success: true, client: process.env.CLIENT, now: Date.parse("2026-01-04"),
      version: "1.4.0", origin: "unknown",
    }).then(counts => console.log(JSON.stringify(counts)));
  `;
  const id = sessionIdentity();
  const invoke = async client => {
    const child = spawn("node", ["-e", program], {
      env: { ...process.env, CLIENT: client, SYNTHETIC: id }, stdio: ["ignore", "pipe", "inherit"],
    });
    const observed = observeChild(child);
    let result = "";
    child.stdout.on("data", data => { result += data; });
    await observed.close;
    return JSON.parse(result);
  };
  const counts = (await Promise.all(["codex", "cursor", "codex"].map(invoke))).flat();
  assert.equal(counts.length, 8);
  assert.equal(new Set(counts.map(c => c.metric)).size, 7);
  assert.deepEqual(counts.filter(c => c.client).map(c => c.client).sort(), ["codex", "cursor"]);
  await disableTelemetry();
  assert.equal(state().active, null);
  await enable();
  assert.deepEqual(await reserveCounts(id, { connected: true }), []);
  const [first] = await reserveCounts(sessionIdentity(), { connected: true, success: false, now: Date.now(), origin: "unknown" });
  assert.equal(first.origin, "reactivated");
});

isolated("a failed transport drops its batch and an old session cannot inherit renewed permission", async () => {
  await enable();
  const sent = [];
  const session = startSession(async (_, { body }) => {
    sent.push(JSON.parse(body));
    throw Error("offline");
  }, "codex");
  try {
    for (let n = 0; n < 20; n++) session.success();
    await until(() => sent.length > 0);
    assert.equal(sent[0].counts.length, 7);
    session.success();
    await sleep(40);
    assert.equal(sent.length, 1);
    await disableTelemetry();
    await enable();
    session.success();
    await sleep(40);
    assert.equal(sent.length, 1);
    assert.equal(state().active.markers, undefined);
  } finally { session.close(); }
});

isolated("withdrawal cancels the active request and discards a queued success", async () => {
  await enable();
  const attempts = [];
  const session = startSession((_, { signal }) => new Promise((_, reject) => {
    attempts.push(signal);
    signal.addEventListener("abort", () => reject(Error("withdrawn")), { once: true });
  }), "cursor");
  try {
    await until(() => attempts.length > 0);
    session.success();
    await disableTelemetry();
    await until(() => attempts[0].aborted);
    await sleep(30);
    assert.equal(attempts.length, 1);
    assert.equal(state().active, null);
    assert.deepEqual(Object.keys(state().retired[0]).sort(), ["expiresAt", "idVersion", "pending", "secret"]);
  } finally { session.close(); }
});

isolated("a hung receiver has a one-second deadline and no automatic retry", async () => {
  await enable();
  const attempts = [];
  const session = startSession((_, { signal }) => new Promise((_, reject) => {
    const start = Date.now();
    signal.addEventListener("abort", () => {
      attempts.push(Date.now() - start);
      reject(Error("timeout"));
    }, { once: true });
  }));
  try {
    await until(() => attempts.length > 0);
    assert.ok(attempts[0] >= 850 && attempts[0] < 2500);
    await sleep(30);
    assert.equal(attempts.length, 1);
  } finally { session.close(); }
});

isolated("an offline trial cannot silently opt in to the public receiver", async () => {
  await enable();
  const old = earlierTrial(1);
  writeFileSync(stateFile(), JSON.stringify(old));
  assert.equal(sessionIdentity(), undefined);
  assert.equal((await telemetryStatus()).consent, false);
  assert.equal(await requestConsent(false, "en", unexpected), false);
  await enable();
  assert.notEqual(sessionIdentity(), old.active.installation_id);
  assert.equal(state().active.notice, NOTICE);
});

isolated("notice 2 is retired once, retains deletion capability and cannot resume on restart", async () => {
  await enable();
  const old = earlierTrial(2);
  old.active.lastAttempt = old.active.acceptedAt;
  writeFileSync(stateFile(), JSON.stringify(old));
  assert.deepEqual(await telemetryStatus(), { consent: false, blocked: false, pending: false });
  assert.equal(state().active, null);
  assert.equal(sessionIdentity(), undefined);
  assert.equal(await withConsent(old.active.installation_id, unexpected), false);
  assert.equal(await requestConsent(false, "es", unexpected), false);
  assert.equal(state().retired.length, 1);
  assert.equal(state().retired[0].pending, false);
  assert.deepEqual(accessKeys(), { keys: [], legacy: true });
  assert.equal(await enable(), true);
  assert.notEqual(sessionIdentity(), old.active.installation_id);
  const sent = [];
  assert.equal(await deleteTelemetry(async proof => { sent.push(proof); return true; }), "deleted");
  assert.deepEqual(sent, [{ deletion_secret: old.active.secret }]);
  assert.deepEqual(state().retired, []);
});

isolated("an MCP session rejects notice 3 before any interactive command", async () => {
  await enable();
  const old = earlierTrial(3);
  writeFileSync(stateFile(), JSON.stringify(old));
  assert.equal(sessionIdentity(), undefined);
  assert.deepEqual(await reserveCounts(old.active.installation_id, { connected: true, now: Date.now() }), []);
  assert.equal(state().active, null);
  assert.deepEqual(state().retired, []);
});

isolated("notice 4 cannot resume or create a retrospective receipt, and its rights keys still work", async () => {
  await enable();
  const old = state();
  old.active.notice = 4;
  old.active.lastAttempt = old.active.acceptedAt;
  writeFileSync(stateFile(), JSON.stringify(old));
  assert.equal(sessionIdentity(), undefined);
  assert.equal(await withConsent(old.active.installation_id, unexpected), false);
  assert.equal(await requestConsent(false, "es", unexpected), false);
  assert.equal(await localReceipt(), null);
  assert.deepEqual(accessKeys().keys, [derive("access/v1", old.active.secret)]);
  const proofs = [];
  assert.equal(await deleteTelemetry(async proof => { proofs.push(proof); return true; }), "deleted");
  assert.deepEqual(proofs, [{deletion_secret: old.active.secret, id_version: 2}]);
  await enable();
  assert.notEqual(sessionIdentity(), old.active.installation_id);
});

isolated("the last local receipt survives erasure, expires once and is replaced or reset without linking IDs", async () => {
  assert.equal(await localReceipt(), null);
  assert.equal(existsSync(stateFile()), false);
  await enable();
  const {acceptedAt} = state().active;
  const receipt = {notice: NOTICE, locale:"en", scope:"directory-usage",
    acceptedAt:new Date(acceptedAt).toISOString(), endedAt:null};
  assert.deepEqual(await localReceipt(), receipt);
  assert.equal(await withConsent(sessionIdentity(), yes), true);
  assert.equal(await deleteTelemetry(yes), "deleted");
  const end = state().lastReceipt.endedAt;
  assert.deepEqual(await localReceipt(), {...receipt, endedAt:new Date(end).toISOString()});
  assert.doesNotMatch(JSON.stringify(state()), /secret|installation_id|markers|lastAttempt/);
  await disableTelemetry();
  assert.equal(state().lastReceipt.endedAt, end);
  const now = Date.now;
  try {
    Date.now = () => end + 90*86400000;
    assert.equal(await localReceipt(), null);
    assert.equal(state().lastReceipt, undefined);
  } finally { Date.now = now; }
  await enable();
  await disableTelemetry();
  await requestConsent(true, "es", yes);
  assert.equal(state().lastReceipt, undefined);
  assert.equal((await localReceipt()).locale, "es");
  await resetTelemetry();
  assert.equal(await localReceipt(), null);
});

isolated("a concurrent reset cancels remaining deletion keys without claiming confirmed erasure", async () => {
  for (let i=0; i<2; i++) {
    await enable();
    assert.equal(await withConsent(sessionIdentity(), yes), true);
    await disableTelemetry();
  }
  let sent=0;
  const outcome=await deleteTelemetry(async () => {
    sent++;
    await resetTelemetry();
    return true;
  });
  assert.equal(sent,1);
  assert.equal(outcome,"unconfirmed");
  assert.deepEqual(state().retired,[]);
  assert.equal(await localReceipt(),null);
});

isolated("notice 5 ends locally with access and withdrawal intact, never upgraded to notice 6", async () => {
  await enable();
  const old = state();
  old.active.notice = 5;
  old.active.lastAttempt = old.active.acceptedAt;
  writeFileSync(stateFile(), JSON.stringify(old));
  assert.equal((await telemetryStatus()).consent, false);
  assert.equal(startSession(unexpected), undefined);
  assert.equal(await requestConsent(false, "en", unexpected), false);
  assert.equal((await localReceipt()).notice, 5);
  assert.deepEqual(accessKeys().keys,[derive("access/v1",old.active.secret)]);
  await enable();
  assert.notEqual(sessionIdentity(),old.active.installation_id);
  assert.equal((await localReceipt()).notice,6);
  assert.equal(state().retired.length,1);
});

isolated("a confirmed declaration is not sent again until missing or expired, and a late ack cannot cross identities",async()=>{
  await enable();
  const id=sessionIdentity();
  const declarations=[];
  const send=result=>withConsent(id,async (_,declaration)=>{declarations.push(declaration);return result;});
  assert.equal(await send(false),false);
  assert.equal(await send(true),true);
  assert.deepEqual(declarations[0],declarations[1]);
  assert.equal(declarations[0].notice,6);
  assert.equal(await send("unconfirmed"),false);
  assert.equal(declarations[2],undefined);
  assert.equal(await send(true),true);
  assert.deepEqual(declarations[3],declarations[0]);
  const stale=state();
  stale.active.confirmedDay=new Date(Date.now()-90*86400000).toISOString().slice(0,10);
  writeFileSync(stateFile(),JSON.stringify(stale));
  let acknowledge;
  const transfer=withConsent(id,(_,decl)=>{
    declarations.push(decl);
    return new Promise(resolve=>{acknowledge=resolve;});
  });
  await until(()=>!!acknowledge);
  assert.deepEqual(declarations[4],declarations[0]);
  await disableTelemetry();
  await enable();
  acknowledge(true);
  assert.equal(await transfer,false);
  assert.equal(state().active.confirmedDay,undefined);
});

isolated("a dormant directory stops without a prompt or a send, even before its first connection", async () => {
  const clock=Date.now;
  const day=86400000, start=Date.parse("2026-12-20T23:59:59Z"), deadline=Date.parse("2027-03-20T00:00:00Z");
  let now=start;
  Date.now=()=>now;
  try {
    assert.ok(await enable());
    const id=sessionIdentity();
    now=deadline-1;
    assert.equal(sessionIdentity(),id);
    now=deadline;
    assert.equal(sessionIdentity(),undefined);
    assert.equal(await withConsent(id,unexpected),false);
    assert.equal(await requestConsent(false,"es",unexpected),false);
    assert.equal((await telemetryStatus()).consent,false);
    assert.equal((await localReceipt()).endedAt,new Date(deadline).toISOString());
    assert.equal(state().retired.length,0);
    now+=90*day;
    assert.equal(await localReceipt(),null);
    assert.ok(await enable());
    assert.notEqual(sessionIdentity(),id);
  } finally { Date.now=clock; }
});

isolated("a live grant survives 90 days but a missing old grant stops locally without resending it",async()=>{
  const clock=Date.now;
  let now=Date.parse("2026-12-20T12:00:00Z");
  Date.now=()=>now;
  try {
    await enable();
    const id=sessionIdentity();
    const post=(result,grant)=>withConsent(id,async (_,declaration)=>{
      assert.equal(!!declaration,grant);
      return result;
    });
    assert.equal(await post(true,true),true);
    now+=89*86400000;
    assert.equal(await post(true,false),true);
    now+=86400000;
    assert.equal(await post(true,false),true);
    assert.equal(sessionIdentity(),id);
    assert.equal(await post("unconfirmed",false),false);
    assert.equal(sessionIdentity(),undefined);
    assert.equal(await requestConsent(false,"en",unexpected),false);
    assert.equal((await telemetryStatus()).consent,false);
    assert.equal(accessKeys().keys.length,1);
    assert.equal(await withConsent(id,unexpected),false);
    assert.ok(await enable());
    assert.notEqual(sessionIdentity(),id);
  } finally { Date.now=clock; }
});

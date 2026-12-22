// Offline rehearsal only. No public endpoint, real enrollment or production keys.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  accessKeys, deleteTelemetry, disableTelemetry, requestConsent, reserveCounts,
  sessionIdentity, telemetryStatus, withConsent,
} from "../../dist/telemetry/preferences.js";
import { report } from "../../dist/telemetry/rights.js";
import { runtime, secret } from "./runtime.mjs";

const DAY = 86400000;
const start = Date.parse("2026-12-14T00:00:00-05:00");
const end = start + 7 * DAY;
const date = ms => new Date(ms).toISOString().slice(0, 10);

test("two separate directories over seven days: consent, privacy threshold, withdrawal and closure",
  { timeout: 60000 }, async t => {
    const home = mkdtempSync(join(tmpdir(), "gsc-volunteer-fixture-"));
    const overrides = { GSC_DATA_DIR: home, CI:"0", DO_NOT_TRACK:"0", GSC_TELEMETRY:"1",
      GSC_TELEMETRY_DISABLED:"0", OTEL_SDK_DISABLED:"false" };
    const saved = Object.fromEntries(Object.keys(overrides).map(k => [k, process.env[k]]));
    Object.assign(process.env, overrides);
    t.after(() => {
      for (const k of Object.keys(overrides)) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive:true, force:true });
    });
    const { db, mf, send, panel, change } = await runtime({ CLOCK:date(start), DAILY_LIMIT:"1000" });
    t.after(() => mf.dispose());
    const select = name => { process.env.GSC_DATA_DIR = join(home, name); };
    const clients = ["codex", "cursor"];
    let submissions = 0;
    // The operator simulates private distribution and a scheduled shutdown.
    // This fixture is not an admission control in the shipped package.
    async function observe(client, now) {
      if (!clients.includes(client) || now < start || now >= end) return;
      select(client);
      const id = sessionIdentity();
      if (!id) return;
      const counts = await reserveCounts(id, { client, version:"1.4.0", origin:"unknown",
        connected:true, success:true, now });
      if (!counts.length) return;
      assert.ok(await withConsent(id, async () => {
        submissions++;
        const res = await send("/v1/counts", { schema:1, installation_id:id, counts }, "PE");
        return res.status === 204;
      }));
    }
    const read = async access_secret => {
      const res = await send("/v1/access", { access_secret });
      assert.equal(res.status, 200);
      return report.parse(await res.json()).records;
    };
    const erase = async proof => (await send("/v1/delete", proof)).status === 204;
    select("declined");
    await requestConsent(false, "es", async () => false);
    assert.equal(sessionIdentity(), undefined);
    assert.deepEqual(accessKeys().keys, []);
    assert.equal(await requestConsent(false, "es", async () => assert.fail("Repeated prompt")), false);
    for (const client of clients) {
      await observe(client, start);
      assert.equal(sessionIdentity(), undefined);
      assert.ok(await requestConsent(false, "es", async () => true));
      assert.deepEqual(accessKeys().keys, []);
    }
    await observe(clients[0], start - 1);
    await observe("other", start);
    assert.equal(submissions, 0);

    const keys = [];
    for (let day = 0; day < 7; day++) {
      const now = start + day * DAY;
      if (day) await change({ CLOCK:date(now) });
      for (const client of clients) {
        await observe(client, now);
        await observe(client, now + 1000);
        if (!day) keys.push(accessKeys().keys[0]);
      }
    }
    assert.equal(submissions, 14);
    assert.ok(keys.every(Boolean) && keys[0] !== keys[1]);
    assert.equal(await db.prepare("SELECT COUNT(DISTINCT k) AS n FROM seen").first("n"), 2);
    assert.deepEqual(await read(secret()), []);
    for (const [i, key] of keys.entries()) {
      const rows = await read(key);
      assert.equal(rows.length, 19);
      assert.deepEqual(rows.filter(r => r.metric === "active_client_week").map(r => r.dimension), [clients[i]]);
    }
    assert.equal(await db.prepare("SELECT SUM(used) AS n FROM budget").first("n"), 38);
    // Simulate verified coverage only in this disposable local database, so
    // the small-group rule is the reason the panel hides these results.
    await db.batch(Array.from({ length:28 }, (_, i) => db.prepare(
      "INSERT INTO coverage(day,verified) VALUES(?,1)").bind(date(end - (i + 1) * DAY))));
    await change({ CLOCK:date(end), INGEST:"off" });
    await observe(clients[1], end);
    assert.equal(submissions, 14);
    assert.equal((await send("/v1/counts", {})).status, 503);
    const res = await panel();
    assert.equal(res.status, 200);
    const html = await res.text();
    for (const label of ["Observadas", "Activas diarias", "Activas semanales"]) {
      assert.ok(html.includes(`<small>${label}</small><strong>—</strong>`));
    }
    assert.doesNotMatch(html, /<span>(Codex|Cursor|Perú|v1\.4\.0)<\/span>/);

    select(clients[0]);
    const previous = sessionIdentity();
    await disableTelemetry();
    assert.equal(sessionIdentity(), undefined);
    assert.equal(await withConsent(previous, async () => {
      submissions++;
      return true;
    }), false);
    assert.equal(submissions, 14);
    assert.equal((await read(keys[0])).length, 19);
    assert.equal(await deleteTelemetry(async () => false), "pending");
    assert.equal((await telemetryStatus()).pending, true);
    assert.equal(await deleteTelemetry(erase), "deleted");
    assert.deepEqual(await read(keys[0]), []);
    assert.deepEqual(accessKeys().keys, []);
    assert.equal((await read(keys[1])).length, 19);
    select(clients[1]);
    assert.equal(await deleteTelemetry(erase), "deleted");
    assert.deepEqual(await read(keys[1]), []);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM seen").first("n"), 0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM suppressed").first("n"), 2);
    await change({ CLOCK:date(end + 90 * DAY) });
    await (await mf.getWorker()).scheduled();
    for (const table of ["seen","suppressed","totals","coverage","budget"]) {
      assert.equal(await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first("n"), 0, table);
    }
    t.diagnostic("Offline only: 14 accepted batches, 38 increments, two suppressions, zero active marks.");
  });

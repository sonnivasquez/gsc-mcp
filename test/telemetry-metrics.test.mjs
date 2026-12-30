import test from "node:test";
import assert from "node:assert/strict";
import { advance, normalizeClient } from "../dist/telemetry/markers.js";
import { parseCountsV1 } from "../dist/telemetry/contract.js";
import { createCounters } from "../dist/telemetry/metrics.js";
import { metrics } from "@opentelemetry/api";

const day = 86400000;
const now = Date.parse("2026-12-31T23:59:59Z");
const active = { now, version: "1.4.0", client: "codex", origin: "unknown", connected: true, success: true };
const names = batch => batch.counts.map(c => c.metric);
const at = (previous, delta, extra) => advance(previous?.next, { ...active, now: now + delta, ...extra });

test("client categories are exact and never copy unrecognized names", () => {
  for (const [name, category] of [
    ["Claude Desktop", "claude_desktop"], ["claude-code", "claude_code"], ["Cursor", "cursor"],
    ["Codex", "codex"], ["Visual Studio Code", "vscode"], ["OpenCode", "opencode"],
    ["Claude", "other"], ["cursor / private-name", "other"], ["__proto__", "other"], [undefined, "other"],
  ]) assert.equal(normalizeClient(name), category);
});

test("a connection alone never implies use, a fresh install or an upgrade", () => {
  assert.equal(at(undefined, 0, { connected: false }), undefined);
  const first = at(undefined, 0, { success: false });
  assert.deepEqual(first.counts, [
    { metric: "first_seen", period: "2026-W53", origin: "unknown" },
    { metric: "connected_day", period: "2026-12-31" },
  ]);
  const use = at(first, 0, { connected: false });
  assert.deepEqual(names(use), ["active_day", "active_week", "active_month", "active_client_week", "active_version_week"]);
  assert.deepEqual(names(at(use, 0)), []);
  const other = at(use, 0, { client: "cursor" });
  assert.deepEqual(other.counts, [{ metric: "active_client_week", period: "2026-W53", client: "cursor" }]);
  const january = at(other, 1000);
  assert.deepEqual(names(january), ["connected_day", "active_day", "active_month"]);
  const monday = at(january, 4 * day);
  assert.deepEqual(names(monday), ["connected_day", "active_day", "active_week", "active_client_week", "active_version_week"]);
  assert.equal(monday.next.week, "2027-W01");
  assert.deepEqual(monday.next.clients, ["codex"]);
  assert.equal(at(monday, 0), undefined);
});

test("upgrades require a successful read in the changed version and deduplicate weekly returns", () => {
  const old = at(undefined, 0);
  const changed = { version: "2.0.0" };
  const opened = at(old, 0, { ...changed, success: false });
  assert.deepEqual(names(opened), []);
  const next = at(opened, 0, changed);
  assert.deepEqual(names(next), ["active_version_week", "updated_week"]);
  const back = at(next, 0);
  assert.deepEqual(names(back), ["updated_week"]);
  assert.deepEqual(names(at(back, 0, changed)), []);
});

test("only known new cohorts activate on UTC days zero through six and expire after that", () => {
  for (const origin of ["new", "reactivated", "existing", "unknown"]) {
    const first = at(undefined, 0, { origin, success: false });
    for (const age of [0, 6, 7, 60]) {
      const use = at(first, age * day);
      const metric = use.counts.find(c => c.metric === "activated_7d");
      assert.equal(metric?.period, age < 7 && origin === "new" ? "2026-W53" : undefined);
      assert.equal(use.next.cohort, undefined);
      assert.ok(parseCountsV1(JSON.stringify({ schema: 1, installation_id: "a".repeat(64), counts: use.counts }),
        now + age * day, new Set(["1.4.0"])));
    }
    assert.equal(at(first, 7 * day, { success: false }).next.cohort, undefined);
  }
});

test("isolated OTel counters collect only deltas and never replace the global provider", async () => {
  const global = metrics.getMeterProvider();
  const local = createCounters();
  try {
    const first = at(undefined, 0, { origin: "new" });
    assert.equal(first.counts.length, 8);
    assert.deepEqual(await local.collect(first.counts), first.counts);
    assert.deepEqual(await local.collect([]), []);
    const second = at(first, day);
    assert.deepEqual(await local.collect(second.counts), second.counts);
    assert.deepEqual(await local.collect([]), []);
    assert.equal(metrics.getMeterProvider(), global);
  } finally { await local.shutdown(); }
});

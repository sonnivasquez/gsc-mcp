import assert from "node:assert/strict";
import test from "node:test";
import { parseCountsV1, parseCountsV2, MAX_COUNTS_BYTES } from "../dist/telemetry/contract.js";

const now = Date.parse("2026-12-18T18:00:00Z");
const week = "2026-W51";
const day = "2026-12-18";
const versions = new Set(["1.3.2", "1.4.0"]);
const connected = { metric: "connected_day", period: day };
const active = { metric: "active_week", period: week };
const client = { metric: "active_client_week", period: week, client: "codex" };
const updated = { metric: "updated_week", period: week, version: "1.4.0" };
const body = { schema: 1, installation_id: "ab".repeat(32), counts: [connected] };
const read = (data, at = now) => parseCountsV1(JSON.stringify(data), at, versions);
const check = (counts, at) => read({ ...body, counts }, at);

test("a v1 batch accepts at most eight unique, closed increments", () => {
  const counts = [
    { metric: "first_seen", period: week, origin: "new" }, connected,
    { metric: "active_day", period: day }, active, { metric: "active_month", period: "2026-12" },
    client, { ...updated, metric: "active_version_week" }, { metric: "activated_7d", period: week },
  ];
  assert.deepEqual(check(counts), { ...body, counts });
  assert.deepEqual(check([updated]).counts, [updated]);
  assert.equal(check([...counts, updated]), null);
  assert.equal(check([]), null);
  assert.equal(check([active, active]), null);
  assert.equal(check([counts[0], { ...counts[0], origin: "unknown" }]), null);
});

test("reject the entire batch on additional fields, private values or unknown versions", () => {
  for (const extra of [{ schema: 2 }, { siteUrl: "example" }, { ip: "example" }, { country: "PE" },
    { deletion_secret: "ab".repeat(32) }, { installation_id: "AB".repeat(32) }, { installation_id: "a" }]) {
    assert.equal(read({ ...body, ...extra }), null);
  }
  for (const extra of [{ ...client, client: "free text" }, { ...active, version: "1.3.2" },
    { ...active, value: 2 }, { ...active, country: "PE" }, { ...active, installation_id: body.installation_id },
    { ...active, metric: "retained_30d" }, { ...updated, version: "99.0.0" },
    { ...client, version: "1.3.2" }, { ...active, metric: "first_seen", origin: "private" }]) {
    assert.equal(check([connected, extra]), null);
  }
  assert.equal(parseCountsV1("{", now, versions), null);
  const padded = JSON.stringify(body).padEnd(MAX_COUNTS_BYTES);
  assert.deepEqual(parseCountsV1(padded, now, versions), body);
  assert.equal(parseCountsV1(padded + " ", now, versions), null);
});

test("use UTC calendar periods, ISO weeks, a bounded rollover and the seven-day cohort", () => {
  const boundary = Date.parse("2027-01-01T00:00:00Z");
  const dec = { metric: "active_month", period: "2026-12" };
  const jan = { ...connected, period: "2027-01-01" };
  const iso = { ...active, period: "2026-W53" };
  assert.ok(check([jan, iso], boundary));
  assert.ok(check([dec], boundary + 999));
  assert.equal(check([dec], boundary + 1000), null);
  assert.equal(check([dec, jan], boundary), null);
  assert.equal(check([{ ...active, period: "2027-W01" }], boundary), null);
  assert.equal(check([{ ...connected, period: "2026-12-17" }]), null);
  assert.equal(check([{ ...connected, period: "2026-12-19" }]), null);
  assert.ok(check([{ metric: "activated_7d", period: "2026-W50" }]));
  assert.equal(check([{ metric: "activated_7d", period: "2026-W49" }]), null);
});

test("public counts reject old grants, private metadata and impossible consent dates", () => {
  const consent = {notice:6, language:"es", action:"opt_in", accepted_day:day};
  const batch = {...body, schema:2, consent, counts:[{metric:"first_seen", period:week, origin:"unknown"}]};
  const parse = value => parseCountsV2(JSON.stringify(value),now,versions);
  assert.deepEqual(parse(batch),batch);
  assert.equal(read(batch), null);
  assert.equal(parse(body), null);
  assert.equal(parse({...batch,consent:undefined}),null);
  for (const extra of [{notice:5},{language:"es_PE"},{action:"decline"},{accepted_day:"2026-02-29"},
    {accepted_day:"2026-12-19"}, {accepted_day:day+"T00:00:00Z"}, {source:"private"}, {email:"user@example.invalid"}]) {
    assert.equal(parse({...batch,consent:{...consent,...extra}}),null);
  }
  assert.equal(parse({...batch,consent,installation_id:"invalid"}),null);
});

test("a declaration expires on UTC day 90 even during the one-second count grace period", () => {
  const at = Date.parse(day);
  const value = (days,period=day) => JSON.stringify({
    ...body, schema:2, counts:[{ ...connected, period }],
    consent:{notice:6,language:"es",action:"opt_in",accepted_day:new Date(at-days*86400000).toISOString().slice(0,10)},
  });
  assert.ok(parseCountsV2(value(89), at, versions));
  assert.equal(parseCountsV2(value(90), at, versions), null);
  assert.equal(parseCountsV2(value(90,"2026-12-17"), at, versions), null);
  assert.ok(parseCountsV2(value(90,"2026-12-17"), at-1, versions));
});

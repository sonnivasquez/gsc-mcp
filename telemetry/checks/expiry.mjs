// Pilot-only probe. Never put the test key on the command line.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const token = readFileSync(0, "utf8").trim();
assert.match(process.argv[2] ?? "", /^(start|status)$/);
if (!/^[0-9a-f]{64}$/.test(token)) throw Error("Provide the pilot key on stdin");
const endpoint = "https://telemetry.gscmcp.dev/_expiry";
async function check(method) {
  const res = await fetch(endpoint, {
    method, headers: { "X-GSC-Pilot": token }, redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const reason = res.headers.get("X-GSC-Pilot-Reason");
  assert.equal(res.status, 200, "Expiry check failed: " +
    (["expiry","expiry-busy"].includes(reason) ? reason : res.status));
  return res.json();
}

let status = await check(process.argv[2] === "start" ? "POST" : "GET");
if (process.argv[2] === "start" && !status.completed) {
  for (let i = 0; i < 15 && !status.completed && !status.failed; i++) {
    await sleep(2000);
    status = await check("GET");
  }
}
const { completed, failed, next } = status;
const iso = time => time && new Date(time).toISOString();
console.log({ completed: iso(completed), failed: iso(failed), next: iso(next) });
assert.ok(completed && (!failed || completed > failed), "No successful expiry run since the last failure");
assert.ok(completed > Date.now() - 86400000 && next > Date.now() && next <= Date.now() + 86700000);
assert.equal(next % 86400000, 300000);

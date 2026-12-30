import assert from "node:assert/strict";
import test from "node:test";
import { compareSemver, fetchRegistryRelease, parseSemver } from "../dist/registry-version.js";

test("registry comparison handles prereleases, metadata and invalid versions", () => {
  assert.equal(compareSemver("1.3.2-rc.2", "1.3.2-rc.10"), -1);
  assert.equal(compareSemver("1.3.2-rc.2", "1.3.2"), -1);
  assert.equal(compareSemver("1.3.2+2", "1.3.2+3"), 0);
  assert.equal(compareSemver("1.3.2-beta", "1.3.2-1"), 1);
  for (const version of ["1.0.01", "1.0.0-01", "1.2.3-.", "9007199254740992.0.0"]) {
    assert.equal(parseSemver(version), null);
  }
});

test("registry deadline covers stalled transport and body even if abort is ignored", async () => {
  const stall = () => new Promise(() => {});
  for (const fetchImpl of [stall, async () => ({ ok: true, json: stall })]) {
    assert.deepEqual(await fetchRegistryRelease(fetchImpl, { timeoutMs: 20 }), { ok: false, reason: "timeout" });
  }
});

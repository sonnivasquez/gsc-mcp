import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { google } from "googleapis";
import * as oauth from "../dist/oauth.js";
import { OAuthTokenProvider, authLogout, authRevoke, authStatusOffline, authStatusOnline } from "../dist/auth-provider.js";
import { getSearchConsoleClient } from "../dist/auth.js";
import { runDoctor, runDoctorOnline } from "../dist/doctor.js";
import { gscListSites } from "../dist/gsc/tools.js";

function select(client, tier) {
  process.env.GSC_OAUTH_CLIENT_ID = client;
  process.env.GSC_ACCESS_MODE = tier;
}
function token(value, expired = false) {
  return {
    access_token: value, refresh_token: "refresh-" + value,
    scope: oauth.scopesForTier(oauth.getScopeTier()).join(" "),
    gsc_client_id: process.env.GSC_OAUTH_CLIENT_ID,
    expiry_date: Date.now() + (expired ? -1000 : 3600000),
  };
}
function isolated(name, fn) {
  test(name, async () => {
    const dir = mkdtempSync(join(tmpdir(), "gsc-isolation-"));
    const saved = { ...process.env };
    const original = google.auth.OAuth2.prototype.refreshAccessToken;
    try {
      for (const key of Object.keys(process.env)) if (key.startsWith("GSC_")) delete process.env[key];
      Object.assign(process.env, { GSC_DATA_DIR: dir, GSC_AUTH_MODE: "oauth", GSC_OAUTH_CLIENT_SECRET: "fixture" });
      select("client-A", "readonly");
      await fn({ dir, legacy: join(dir, "oauth-token.json"), provider: new OAuthTokenProvider() });
    } finally {
      google.auth.OAuth2.prototype.refreshAccessToken = original;
      for (const key of Object.keys(process.env)) if (key.startsWith("GSC_")) delete process.env[key];
      for (const [key, value] of Object.entries(saved)) if (key.startsWith("GSC_")) process.env[key] = value;
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

isolated("two clients and two modes share a directory without sharing credentials or SDK clients", async ({ dir, provider }) => {
  const pairs = [["client-A", "readonly"], ["client-A", "full"], ["client-B", "readonly"], ["client-B", "full"]];
  for (const [id, mode] of pairs) {
    select(id, mode);
    oauth.saveCachedToken(token(id + mode));
  }
  assert.equal(readdirSync(dir).length, 4);
  for (const file of readdirSync(dir)) assert.match(file, /^oauth-token\.[a-f0-9]{64}\.(readonly|full)\.json$/);
  for (const [id, mode] of pairs) {
    select(id, mode);
    assert.equal(await provider.getAccessToken(), id + mode);
    assert.equal((await getSearchConsoleClient()).context._options.auth.credentials.access_token, id + mode);
    assert.equal(authStatusOffline().session, "cached");
  }
  authLogout();
  await assert.rejects(getSearchConsoleClient(), /AUTH_SESSION_MISMATCH/);
  assert.equal(readdirSync(dir).length, 3);
  select("client-B", "readonly");
  assert.equal(await provider.getAccessToken(), "client-Breadonly");
});

isolated("legacy grants are read only for their owner and never reused across modes", async ({ legacy, provider }) => {
  select("client-A", "full");
  const full = JSON.stringify(token("legacy-full"));
  writeFileSync(legacy, full);
  assert.equal(await provider.getAccessToken(), "legacy-full");
  select("client-A", "readonly");
  assert.equal(oauth.loadCachedToken(), null);
  assert.match(authLogout(), /No matching/);
  await assert.rejects(authRevoke(true, async () => assert.fail("must not revoke another grant")), /AUTH_SESSION_MISMATCH/);
  oauth.saveCachedToken(token("isolated-read"));
  assert.equal(await provider.getAccessToken(), "isolated-read");
  authLogout();
  assert.equal(readFileSync(legacy, "utf8"), full);
  select("client-B", "full");
  assert.equal(oauth.clearCachedToken(), false);
  select("client-A", "full");
  assert.equal(await provider.getAccessToken(), "legacy-full");
  oauth.saveCachedToken(token("replacement"));
  assert.equal(await provider.getAccessToken(), "replacement");
  authLogout();
  assert.equal(existsSync(legacy), false);
  await assert.rejects(provider.getAccessToken(), /AUTH_REQUIRED/);
});

isolated("mismatch is distinct from expiry across CLI and MCP without revealing credentials", async ({ provider }) => {
  oauth.saveCachedToken(token("private-marker"));
  select("client-A", "full");
  let calls = 0;
  const fetchImpl = async () => { calls++; throw Error("unexpected request"); };
  const offline = authStatusOffline();
  const online = await authStatusOnline(fetchImpl, provider);
  const doctor = runDoctor();
  const check = await runDoctorOnline({ provider, fetchImpl, versionFetchImpl: async () => Response.json({ "dist-tags": { latest: "1.2.0" } }) });
  const mcp = await gscListSites({ provider, fetchImpl, allowlist: ["all"] });
  for (const result of [offline, online, doctor, check, mcp]) {
    assert.match(JSON.stringify(result), /AUTH_SESSION_MISMATCH/);
    assert.doesNotMatch(JSON.stringify(result), /private-marker|client-A|refresh_token/);
  }
  assert.equal(mcp.error.code, "AUTH_SESSION_MISMATCH");
  assert.equal(offline.session, "none");
  assert.equal(calls, 0);
});

isolated("invalid scoped files fail closed instead of falling back to a valid legacy grant", async ({ legacy, provider }) => {
  writeFileSync(legacy, JSON.stringify(token("old")));
  const file = oauth.cachedTokenPath();
  writeFileSync(file, "{");
  await assert.rejects(provider.getAccessToken(), /AUTH_REQUIRED/);
  writeFileSync(file, JSON.stringify({ ...token("wrong-client"), gsc_client_id: "client-B" }));
  await assert.rejects(provider.getAccessToken(), /AUTH_SESSION_MISMATCH/);
  await assert.rejects(authRevoke(true, async () => assert.fail()), /AUTH_SESSION_MISMATCH/);
  assert.equal(existsSync(legacy), true);
  assert.equal(existsSync(file), true);
});

isolated("concurrent refreshes stay with their original file and preserve refresh tokens", async ({ provider, dir }) => {
  const waits = new Map();
  google.auth.OAuth2.prototype.refreshAccessToken = function () {
    const wait = Promise.withResolvers();
    waits.set(this.credentials.refresh_token, wait);
    return wait.promise;
  };
  const requests = [];
  for (const mode of ["readonly", "full"]) {
    select("client-A", mode);
    oauth.saveCachedToken(token(mode, true));
    requests.push(provider.getAccessToken());
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(waits.size, 2);
  for (const mode of ["full", "readonly"]) {
    waits.get("refresh-" + mode).resolve({ credentials: { access_token: "new-" + mode, expiry_date: Date.now() + 3600000 } });
  }
  assert.deepEqual(await Promise.all(requests), ["new-readonly", "new-full"]);
  for (const mode of ["readonly", "full"]) {
    select("client-A", mode);
    assert.equal(oauth.loadCachedToken().refresh_token, "refresh-" + mode);
    assert.equal(await provider.getAccessToken(), "new-" + mode);
  }
  assert.equal(readdirSync(dir).length, 2);
});

isolated("a late refresh cannot resurrect a logged-out session or widen its permissions", async ({ provider }) => {
  const wait = Promise.withResolvers();
  google.auth.OAuth2.prototype.refreshAccessToken = () => wait.promise;
  oauth.saveCachedToken(token("outgoing", true));
  const request = provider.getAccessToken();
  authLogout();
  wait.resolve({ credentials: { access_token: "late" } });
  await assert.rejects(request, /AUTH_REQUIRED/);
  assert.equal(oauth.loadCachedToken(), null);
  const original = token("restricted", true);
  oauth.saveCachedToken(original);
  google.auth.OAuth2.prototype.refreshAccessToken = async () => ({ credentials: { access_token: "unexpected", scope: oauth.scopesForTier("full").join(" ") } });
  await assert.rejects(provider.getAccessToken(), /AUTH_SESSION_MISMATCH/);
  assert.deepEqual(oauth.loadCachedToken(), original);
  assert.throws(() => oauth.saveCachedToken({ ...original, gsc_client_id: "client-B" }), /AUTH_SESSION_MISMATCH/);
});

isolated("revoke preserves unrelated sessions and never reports a failed Google request as successful", async ({ provider }) => {
  oauth.saveCachedToken(token("read"));
  select("client-A", "full");
  oauth.saveCachedToken(token("write"));
  await assert.rejects(authRevoke(true, async () => new Response("", { status: 403 })), /revocation failed/);
  assert.equal(await provider.getAccessToken(), "write");
  await authRevoke(true, async (url, init) => {
    assert.equal(init.method, "POST");
    assert.equal(url, "https://oauth2.googleapis.com/revoke");
    assert.equal(new URLSearchParams(init.body).get("token"), "refresh-write");
    return new Response("");
  });
  assert.equal(oauth.loadCachedToken(), null);
  select("client-A", "readonly");
  assert.equal(await provider.getAccessToken(), "read");
});

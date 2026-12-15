import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { google } from "googleapis";
import { OAuthTokenProvider } from "../dist/auth-provider.js";
import { cachedTokenPath, scopesForTier } from "../dist/oauth.js";
import { FetchGscDataSource } from "../dist/gsc/client.js";
import { RequestBudget } from "../dist/gsc/budget.js";
import { gscInspectUrls, gscListSites } from "../dist/gsc/tools.js";

test("OAuth metrics count one shared renewal, no cached reads, and failed renewals separately from data", async () => {
  const directory = mkdtempSync(join(tmpdir(), "gsc-auth-metrics-"));
  const env = {
    GSC_DATA_DIR: directory, GSC_ACCESS_MODE: "readonly", GSC_AUTH_MODE: "oauth",
    GSC_OAUTH_CLIENT_ID: "test-client", GSC_OAUTH_CLIENT_SECRET: "fixture",
  };
  const previous = { ...process.env };
  const original = google.auth.OAuth2.prototype.refreshAccessToken;
  try {
    Object.assign(process.env, env);
    delete process.env.GSC_OAUTH_SECRETS_FILE;
    const expire = () => writeFileSync(cachedTokenPath(), JSON.stringify({
      refresh_token: "fixture", scope: scopesForTier("readonly").join(" "), expiry_date: 1,
      gsc_client_id: env.GSC_OAUTH_CLIENT_ID,
    }));
    expire();
    const deps = {
      provider: new OAuthTokenProvider(), allowlist: null,
      fetchImpl: async () => Response.json({ inspectionResult: {} }),
    };
    let refreshes = 0;
    google.auth.OAuth2.prototype.refreshAccessToken = async () => {
      refreshes++;
      return { credentials: { access_token: "fake", expiry_date: Date.now() + 3600000 } };
    };
    const input = { siteUrl: "sc-domain:example.com", urls: ["a", "b", "c"].map(key => `https://example.com/${key}`) };
    const first = await gscInspectUrls(input, deps);
    assert.equal(first.status, "ok");
    assert.equal(first.meta.googleDataAttempts, 3);
    assert.equal(first.meta.oauthAttempts, 1);
    assert.equal((await gscListSites(deps)).meta.oauthAttempts, 0);
    assert.equal(refreshes, 1);
    expire();
    google.auth.OAuth2.prototype.refreshAccessToken = async () => { throw new Error("fixture-private"); };
    const failed = await gscListSites(deps);
    assert.equal(failed.status, "error");
    assert.equal(failed.meta.googleDataAttempts, 0);
    assert.equal(failed.meta.oauthAttempts, 1);
    assert.doesNotMatch(JSON.stringify(failed), /fixture-private/);
  } finally {
    google.auth.OAuth2.prototype.refreshAccessToken = original;
    for (const name of [...Object.keys(env), "GSC_OAUTH_SECRETS_FILE"]) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

test("waiting for a token is bounded and cannot start a late data request", async () => {
  let calls = 0;
  const budget = new RequestBudget();
  const ds = new FetchGscDataSource({
    getAccessToken: () => new Promise(resolve => setTimeout(() => resolve("late"), 70)),
  }, { budget, timeoutMs: 15, fetchImpl: async () => (++calls, Response.json({})) });
  await assert.rejects(ds.listSites(), { code: "UPSTREAM_TIMEOUT" });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(budget.attemptsUsed, 0);
  assert.equal(calls, 0);
});

test("repeated renewals share a separate ceiling and never consume a data attempt on failure", async () => {
  const budget = new RequestBudget();
  let renewals = 0;
  const deps = {
    budget,
    provider: { getAccessToken: async onRenewal => { onRenewal(); renewals++; return "fake"; } },
    fetchImpl: async () => Response.json({}),
  };
  for (let i = 0; i < 3; i++) assert.equal((await gscListSites(deps)).status, "ok");
  const last = await gscListSites(deps);
  assert.equal(last.error.code, "REQUEST_BUDGET_EXCEEDED");
  assert.equal(last.meta.googleDataAttempts, 3);
  assert.equal(last.meta.oauthAttempts, 3);
  assert.equal(renewals, 3);
});

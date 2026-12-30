import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createMcpClientRunner, MCP_TEST_TIMEOUT_MS } from "./helpers/mcp-client.mjs";
import { parseCountsV2 } from "../dist/telemetry/contract.js";
import { CLI_VERSION } from "../dist/version.js";

// A real MCP handshake and compiled handlers with synthetic results. Replace
// network access before loading the server, including the SDK's dependencies.
const driver = `
const fs = require("node:fs");
const { mode, log } = process.env;
const note = obj => fs.appendFileSync(log, JSON.stringify(obj) + "\\n");
const forbidden = () => { note({ network: true }); throw Error("unexpected network"); };
global.fetch = require("node:http").request = require("node:https").request =
  require("node:dns").lookup = require("node:net").Socket.prototype.connect = forbidden;
const prefs = require("./dist/telemetry/preferences.js");
const tools = require("./dist/gsc/tools.js");
tools.gscSearchAnalytics = async args => ({
  status: args.siteUrl === "error" ? "error" : args.siteUrl === "partial" ? "partial" : "ok",
  data: { rows: [], private: "PRIVATE_SEO" },
  meta: { coverage: { apiPaginationComplete: args.siteUrl !== "incomplete" } },
});
const receive = async (url, { signal, ...options }) => {
  note({ url, options });
  if (mode === "hang") {
    return new Promise((_, reject) => {
      const handle = setInterval(() => {}, 1000);
      signal.addEventListener("abort", () => {
        clearInterval(handle);
        note({ aborted: signal.reason.name });
        reject(signal.reason);
      }, { once: true });
    });
  }
  return new Response(null, { status: 204 });
};
(async () => {
  if (mode !== "absent") await prefs.requestConsent(false, "en", async () => mode !== "declined");
  if (mode === "blocked") process.env.DO_NOT_TRACK = "1";
  if (mode === "corrupt") fs.writeFileSync(process.env.GSC_DATA_DIR + "/.gsc-telemetry.json", "{");
  if (mode === "live" || mode === "hang") {
    const reader = require("@opentelemetry/sdk-metrics").MetricReader.prototype;
    const collect = reader.collect;
    reader.collect = async function(...args) {
      const result = await collect.apply(this, args);
      note({ sdk: result.resourceMetrics });
      return result;
    };
  }
  process.on("exit", () => note({ loaded: Object.keys(require.cache).some(k => k.includes("sdk-metrics")) }));
  global.fetch = receive;
  require("./dist/index.js");
})();
`;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function run(mode, work) {
  const root = mkdtempSync(join(tmpdir(), "gsc-wire-"));
  const log = join(root, "wire");
  const records = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(row => JSON.parse(row)) : [];
  let state;
  let stderr = "";
  const errors = [];
  const runner = createMcpClientRunner({
    makeTransport: opts => {
      state = join(opts.env.GSC_DATA_DIR, ".gsc-telemetry.json");
      const transport = new StdioClientTransport({ ...opts, command: "node", args: ["-e", driver] });
      transport.stderr.on("data", data => { stderr += data; });
      const read = transport.onmessage;
      transport.onmessage = message => {
        if (/[a-f0-9]{64}/.test(JSON.stringify(message))) errors.push("identity in stdout");
        read?.(message);
      };
      transport.onerror = () => errors.push("invalid stdio message");
      return transport;
    },
  });
  try {
    await runner({
      name: "PRIVATE_DEVICE", env: {
        mode, log, CI: "0", DO_NOT_TRACK: "0", GSC_UPDATE_CHECK: "0", OTEL_SDK_DISABLED: "false",
        OTEL_RESOURCE_ATTRIBUTES: "device.id=PRIVATE_DEVICE", OTEL_SERVICE_NAME: "PRIVATE_SERVICE",
        OTEL_EXPORTER_OTLP_ENDPOINT: "https://PRIVATE_ENDPOINT.invalid",
      },
    }, async (client, options) => {
      const query = async siteUrl => {
        const result = await client.callTool({
          name: "gsc_search_analytics",
          arguments: { siteUrl, startDate: "2026-01-01", endDate: "2026-01-01", dimensions: ["query"], compact: true },
        }, undefined, options);
        assert.ok(!result.isError, result.content[0].text);
        return result;
      };
      await work({ records, client, query, state: () => JSON.parse(readFileSync(state, "utf8")) });
    });
    assert.deepEqual(errors, []);
    assert.doesNotMatch(stderr, /PRIVATE_|[a-f0-9]{64}/);
    assert.ok(!records().some(row => row.network));
    return records();
  } finally { rmSync(root, { recursive: true, force: true }); }
}

async function waitFor(check) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await sleep(10);
  }
  assert.fail("missing synthetic transmission");
}

test("no SDK, DNS, HTTP or usage markers in the packaged entrypoint without valid consent", { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  for (const mode of ["absent", "declined", "blocked", "corrupt"]) {
    const trace = await run(mode, async ({ query, state }) => {
      await query("PRIVATE_PROPERTY");
      if (mode === "blocked") assert.equal(state().active.markers, undefined);
    });
    assert.deepEqual(trace, [{ loaded: false }], mode);
  }
});

test("only completed reads are active, OTel and the v2 wire exclude sensitive canaries", { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  const trace = await run("live", async ({ records, client, query, state }) => {
    await waitFor(() => records().some(r => r.url));
    await client.listTools();
    await client.callTool({ name: "gsc_capabilities", arguments: {} });
    for (const name of ["error", "partial", "incomplete"]) await query(name);
    await sleep(30);
    assert.equal(records().filter(r => r.url).length, 1);
    const result = await query("PRIVATE_PROPERTY");
    assert.deepEqual(JSON.parse(result.content[0].text).data.rows, []);
    await waitFor(() => records().filter(r => r.url).length === 2);
    await query("PRIVATE_PROPERTY");
    const { installation_id, secret } = state().active;
    const messages = records().filter(r => r.url);
    for (const { url, options } of messages) {
      assert.equal(url, "https://telemetry.gscmcp.dev/v1/counts");
      assert.equal(options.method, "POST");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.deepEqual(options.headers, { "Content-Type": "application/json" });
      const body = parseCountsV2(options.body, Date.now(), new Set([CLI_VERSION]));
      assert.equal(body?.installation_id, installation_id);
      assert.equal(options.body.split(installation_id).length, 2);
    }
    assert.equal(JSON.stringify(records()).split(installation_id).length, 3);
    assert.ok(!JSON.stringify(records()).includes(secret));
    assert.deepEqual(JSON.parse(messages[0].options.body).counts.map(c => c.metric), ["first_seen", "connected_day"]);
    const first = JSON.parse(messages[0].options.body);
    assert.equal(first.consent.notice, 6);
    assert.equal(first.consent.action, "opt_in");
    assert.ok(!first.consent.accepted_day.includes("T"));
    const active = JSON.parse(messages[1].options.body).counts;
    assert.equal(active.length, 5);
    assert.equal(active.find(c => c.client).client, "other");
  });
  assert.equal(trace.filter(r => r.url).length, 2);
  assert.doesNotMatch(JSON.stringify(trace), /PRIVATE_|country|deletion_secret/);
  assert.equal(trace.filter(r => r.sdk).length, 2);
  for (const { sdk } of trace.filter(r => r.sdk)) {
    for (const metric of sdk.scopeMetrics.flatMap(s => s.metrics)) {
      for (const point of metric.dataPoints) assert.deepEqual(point.attributes, {});
    }
  }
});

test("stdio ends an in-flight request without waiting for the timeout or blocking SEO", { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  const trace = await run("hang", async ({ records, query }) => {
    await waitFor(() => records().some(r => r.url));
    const result = await query("PRIVATE_PROPERTY");
    assert.equal(JSON.parse(result.content[0].text).status, "ok");
    assert.ok(!records().some(r => r.aborted));
  });
  assert.equal(trace.find(r => r.aborted)?.aborted, "AbortError");
  assert.equal(trace.filter(r => r.url).length, 1);
});

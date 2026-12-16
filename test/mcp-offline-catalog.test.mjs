import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createMcpClientRunner, MCP_TEST_TIMEOUT_MS, withMcpClient } from "./helpers/mcp-client.mjs";

const allowed = "sc-domain:allowed.example";
const siteUrl = "sc-domain:outside.example";
const url = "https://outside.example/p";
const period = { siteUrl, preset: "last_7_days" };

function toolInputs(siteUrl, url) {
  const period = { siteUrl, preset: "last_7_days" };
  return {
    gsc_capabilities: {},
    gsc_list_sites: {},
    gsc_submit_url: { url },
    gsc_submit_batch: { urls: [url] },
    gsc_submit_sitemap: { site_url: siteUrl },
    gsc_genai_conversation_queries: { site_url: siteUrl },
    gsc_image_page_audit: { urls: [url] },
    gsc_search_analytics: { siteUrl, startDate: "2026-08-01", endDate: "2026-08-28", dimensions: ["page"], scope: "generativeAi" },
    gsc_list_sitemaps: { siteUrl },
    gsc_inspect_urls: { siteUrl, urls: [url] },
    gsc_get_dataset: { datasetId: "unavailable" },
    gsc_export_dataset: { datasetId: "unavailable", format: "json" },
    gsc_performance_overview: period,
    gsc_compare_periods: { ...period, dimension: "query", baseline: "previous_period" },
    gsc_page_queries: { ...period, pageUrl: url },
    gsc_query_pages: { ...period, query: "sample" },
    gsc_find_opportunities: { ...period, kind: "low_ctr" },
    gsc_detect_cannibalization: period,
    gsc_analyze_segments: { ...period, segments: [{ id: "all", label: "All" }] },
    gsc_analyze_traffic_drop: period,
    gsc_content_decay: period,
    gsc_check_alerts: period,
    gsc_content_candidates: period,
    gsc_content_recommendations: period,
    gsc_multi_site_overview: { sites: [siteUrl], preset: period.preset },
    gsc_generate_report: { ...period, siteUrl: allowed, sections: ["limitations"] },
    gsc_verify_claim: { ...period, metric: "clicks", value: 0 },
    gsc_compare_web_image: period,
    gsc_check_update_impact: period,
  };
}

// The subprocess has a temporary HOME, no OAuth session and a closed property list.
// Exercise actual registration, transport and validation without contacting Google.
test("all 34 tools and all prompts respond over stdio with offline, gated inputs", { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  const inputs = {
    ...toolInputs(siteUrl, url),
    gsc_page_audit: { siteUrl, urls: [url] },
    gsc_indexing_audit: { siteUrl, urls: [url] },
    gsc_internal_link_audit: { siteUrl, startUrls: [url] },
    gsc_change_impact: { siteUrl, action: "list" },
    gsc_migration_audit: { sourceSiteUrl: siteUrl, targetSiteUrl: allowed, mappings: [{ oldUrl: url, newUrl: "https://allowed.example/p" }] },
  };
  await withMcpClient({ name: "offline-full-catalog", env: { GSC_UPDATE_CHECK: "0", GSC_SITE_URLS: allowed, GSC_ACCESS_MODE: "readonly" } }, async (client, options) => {
    const { tools } = await client.listTools(undefined, options);
    assert.deepEqual(tools.map((tool) => tool.name).sort(), Object.keys(inputs).sort());
    for (const [name, args] of Object.entries(inputs)) {
      const response = await client.callTool({ name, arguments: args }, undefined, options);
      const text = response.content.find((item) => item.type === "text").text;
      if (["gsc_genai_conversation_queries", "gsc_image_page_audit"].includes(name)) {
        assert.match(text, /PROPERTY_NOT_ALLOWED/, name);
        continue;
      }
      assert.ok(text.startsWith("{"), name + " expected a JSON reply, got " + text.slice(0, 160));
      const data = JSON.parse(text);
      if (name.startsWith("gsc_submit_")) {
        const item = data.results?.[0] ?? data;
        assert.equal(item.success, false);
        assert.match(item.error, /readonly/, name);
        continue;
      }
      assert.equal(data.meta.googleDataAttempts, 0, name);
      if (["gsc_capabilities", "gsc_generate_report"].includes(name)) {
        assert.equal(data.status, "ok", name);
      } else {
        const expected = {
          gsc_list_sites: "AUTH_REQUIRED",
          gsc_get_dataset: "DATASET_NOT_FOUND",
          gsc_export_dataset: "INVALID_ARGUMENT",
        }[name] ?? "PROPERTY_NOT_ALLOWED";
        assert.equal(data.error?.code, expected, name);
      }
    }
    // Reject typos in declared closed objects before a broader query can run.
    for (const extra of [
      { countryFilter: "per" },
      { filters: [{ dimension: "country", expression: "per", operator: "equals", typo: true }] },
    ]) {
      const response = await client.callTool({
        name: "gsc_search_analytics", arguments: { ...inputs.gsc_search_analytics, ...extra },
      }, undefined, options);
      assert.equal(response.isError, true);
    }
    const { prompts } = await client.listPrompts(undefined, options);
    assert.equal(prompts.length, 3);
    for (const prompt of prompts) {
      const args = Object.fromEntries(prompt.arguments.map((arg) => [arg.name, arg.name === "siteUrl" ? siteUrl : url]));
      const response = await client.getPrompt({ name: prompt.name, arguments: args }, options);
      assert.ok(response.messages[0].content.text.includes(siteUrl));
    }
    const invalid = await client.callTool({
      name: "gsc_content_candidates",
      arguments: { ...period, filters: [{ dimension: "country", operator: "invalid", expression: "per" }] },
    }, undefined, options);
    assert.equal(invalid.isError, true);
  });
});

test("stdio round trips succeed for all 23 core reads and local tools on simulated provider data", { timeout: MCP_TEST_TIMEOUT_MS }, async () => {
  const entry = fileURLToPath(new URL("../fixtures/gsc-stdio-reads.mjs", import.meta.url));
  const withFixtures = createMcpClientRunner({
    makeTransport: options => new StdioClientTransport({ ...options, args: [entry] }),
  });
  const inputs = toolInputs(allowed, "https://allowed.example/p");
  Object.assign(inputs.gsc_search_analytics, {
    filters: [{ dimension: "country", operator: "equals", expression: "per" }],
    dataState: "all", searchType: "webMultimodal",
  });
  delete inputs.gsc_generate_report.sections;
  const env = { GSC_UPDATE_CHECK: "0", GSC_SITE_URLS: allowed, GSC_ACCESS_MODE: "readonly", GSC_EXPORTS: "1" };
  await withFixtures({ name: "simulated-core-catalog", env }, async (client, options) => {
    const responses = {};
    for (const [name, args] of Object.entries(inputs)) {
      if (name.startsWith("gsc_submit_") || ["gsc_image_page_audit", "gsc_genai_conversation_queries", "gsc_check_update_impact"].includes(name)) continue;
      if ("datasetId" in args) args.datasetId = responses.gsc_search_analytics.meta.datasetId;
      const reply = await client.callTool({ name, arguments: args }, undefined, options);
      assert.ok(!reply.isError, name + " " + reply.content[0].text.slice(0, 120));
      const json = JSON.parse(reply.content[0].text);
      assert.equal(json.status, "ok", name + " " + JSON.stringify(json.error));
      assert.ok(!json.meta.incomplete, name);
      assert.ok(json.meta.googleDataAttempts <= 12, name);
      assert.doesNotMatch(reply.content[0].text, /test-token|hidden\.example/, name);
      responses[name] = json;
    }
    assert.equal(Object.keys(responses).length, 23);
    assert.equal(responses.gsc_search_analytics.meta.provenance.responseAggregationType, "byPage");
    assert.ok(!("position" in responses.gsc_get_dataset.data.rows[0]));
    assert.equal(responses.gsc_get_dataset.data.rows[0].clicks, 15);
    assert.equal(responses.gsc_export_dataset.meta.googleDataAttempts, 0);
    assert.equal(responses.gsc_inspect_urls.data.results[0].result.inspectionResult.indexStatusResult.verdict, "PASS");
    assert.equal(responses.gsc_verify_claim.data.verification.verdict, "contradicted");
    const [current, previous] = responses.gsc_compare_periods.meta.sources;
    assert.equal(Date.parse(current.period.startDate) - Date.parse(previous.period.startDate), 7 * 86400000);
  });
});

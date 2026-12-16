// Isolated child for the MCP read-path test. Never import this fixture in the server.
import { OAuthTokenProvider } from "../dist/auth-provider.js";

const siteUrl = "sc-domain:allowed.example";
const sites = "https://www.googleapis.com/webmasters/v3/sites";
const property = sites + "/" + encodeURIComponent(siteUrl);
const inspect = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";

OAuthTokenProvider.prototype.getAccessToken = async () => "test-token";
globalThis.fetch = async (url, init) => {
  if (init.headers.Authorization !== "Bearer test-token" || init.redirect !== "error") throw Error("Unexpected transport");
  if (url === sites) return Response.json({ siteEntry: [{ siteUrl }, { siteUrl: "sc-domain:hidden.example" }] });
  if (url === property + "/sitemaps") return Response.json({ sitemap: [{ path: "https://allowed.example/sitemap.xml" }] });
  const body = JSON.parse(init.body);
  if (url === inspect && body.siteUrl === siteUrl) {
    return Response.json({ inspectionResult: { indexStatusResult: { verdict: "PASS" } } });
  }
  if (url !== property + "/searchAnalytics/query" || init.method !== "POST" || !body.type) throw Error("Unexpected endpoint");
  const keys = {
    date: body.startDate, query: "sample", page: "https://allowed.example/p", device: "MOBILE", country: "per",
  };
  const filters = body.dimensionFilterGroups?.[0]?.filters ?? [];
  if (body.scope === "generativeAi" &&
      (body.dataState !== "all" || body.type !== "webMultimodal" || filters[0]?.expression !== "per")) {
    throw Error("An advertised option was lost in transit");
  }
  const clicks = body.type === "image" ? 2 : 15;
  return Response.json({
    responseAggregationType: "byPage",
    rows: [{
      keys: body.dimensions.map(d => keys[d]), clicks, impressions: 1000, ctr: clicks / 1000,
      ...(body.scope !== "generativeAi" && { position: 18.5 }),
    }],
  });
};

await import("../dist/index.js");

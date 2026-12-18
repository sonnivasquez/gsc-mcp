// Isolated stdio process. The target directory can be an unpacked release.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const dist = pathToFileURL(resolve("dist") + "/");
const { OAuthTokenProvider } = await import(new URL("auth-provider.js", dist));
const rows = JSON.parse(readFileSync(new URL("pagination.json", import.meta.url), "utf8")).rows;
OAuthTokenProvider.prototype.getAccessToken = async () => "fixture-token";
globalThis.fetch = async (url, options) => {
  const endpoint = "https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aallowed.example/searchAnalytics/query";
  if (url !== endpoint || options.method !== "POST" || options.headers.Authorization !== "Bearer fixture-token") {
    throw Error("Unexpected request in offline baseline");
  }
  const { startDate, dimensions, startRow = 0, rowLimit } = JSON.parse(options.body);
  const totals = { clicks: 150, impressions: 1500, ctr: 0.1, position: 6 };
  const data = startDate === "2026-08-02" ? [] : dimensions[0] === "query" ? rows :
    [{ ...totals, keys: dimensions.length ? [startDate] : [] }];
  return Response.json({ responseAggregationType: "byProperty", rows: data.slice(startRow, startRow + rowLimit) });
};
await import(new URL("index.js", dist));

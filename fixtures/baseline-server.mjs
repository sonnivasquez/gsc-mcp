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
  const request = JSON.parse(options.body);
  const { startDate, dimensions, startRow = 0, rowLimit } = request;
  if ("compact" in request) throw Error("Presentation flag reached the provider");
  if (startDate === "2026-08-03" || startDate === "2026-08-04") {
    const filters = request.dimensionFilterGroups?.[0];
    if (filters?.filters?.[0]?.expression !== "MOBILE" || filters?.filterLists?.[0]?.expressions?.[0] !== "PER") {
      throw Error("Filters lost in transit");
    }
    const prefix = startDate === "2026-08-04" ? "long query ".repeat(20) : "";
    const page = Array.from({ length: 200 }, (_, i) => ({
      keys: [prefix + "café  \"azul\" ☕ " + i, "per"], clicks: 200 - i, impressions: 1000,
      ctr: (200 - i) / 1000, position: 4.25,
    }));
    return Response.json({
      responseAggregationType: "byProperty", metadata: { first_incomplete_date: startDate },
      rows: page.slice(startRow, startRow + rowLimit),
    });
  }
  if (startDate === "2026-01-01" && dimensions[0] === "date") {
    const series = Array.from({ length: 90 }, (_, i) => ({
      keys: [new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)],
      clicks: 1, impressions: 10, ctr: 0.1, position: 6,
    }));
    return Response.json({ responseAggregationType: "byProperty", rows: series.slice(startRow, startRow + rowLimit) });
  }
  const totals = { clicks: 150, impressions: 1500, ctr: 0.1, position: 6 };
  const data = startDate === "2026-08-02" ? [] : dimensions[0] === "query" ? rows :
    [{ ...totals, keys: dimensions.length ? [startDate] : [] }];
  return Response.json({ responseAggregationType: "byProperty", rows: data.slice(startRow, startRow + rowLimit) });
};
await import(new URL("index.js", dist));

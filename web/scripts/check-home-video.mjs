// Check the server-rendered homepage that crawlers receive, without starting a preview server.
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import server from "../dist/server/index.js";

const home = "https://gscmcp.dev/";
const response = await server.fetch(new Request(home));
assert.equal(response.status, 200);
const html = await response.text();
const nodes = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
  .flatMap(([, json]) => {
    const data = JSON.parse(json);
    return data["@graph"] ?? data;
  });
const videos = nodes.filter((node) => node["@type"] === "VideoObject");
assert.equal(videos.length, 1, "Expected one VideoObject on the homepage");
const [video] = videos;
const app = nodes.find((node) => node["@type"] === "SoftwareApplication");
assert.equal(video["@id"], home + "#demo");
assert.equal(app?.video?.["@id"], video["@id"]);
assert.ok(video.name && video.description);
assert.ok(Number.isFinite(Date.parse(video.uploadDate)), "Missing or invalid video uploadDate");

const section = html.match(/<section\b[^>]*id="demo"[^>]*>([\s\S]*?)<\/section>/)?.[1];
assert.ok(section, "Missing video section");
const seconds = section.match(/<figcaption[^>]*>[\s\S]*?(\d+)(?:<!-- -->)? seconds/)?.[1];
assert.ok(seconds, "Missing visible duration");
assert.equal(video.duration, `PT${seconds}S`);
for (const [url, path] of [
  [video.contentUrl, section.match(/<source\b[^>]*src="([^"]+)"/)?.[1]],
  [video.thumbnailUrl, section.match(/<video\b[^>]*poster="([^"]+)"/)?.[1]],
]) {
  assert.ok(path?.startsWith("/guides/"), "Expected a local demo asset");
  assert.equal(url, new URL(path, home).href);
  const asset = await stat(new URL(`../dist/client${path}`, import.meta.url));
  assert.ok(asset.isFile() && asset.size > 0, `Empty video asset: ${path}`);
}
console.log("Homepage VideoObject matches the player and built assets");

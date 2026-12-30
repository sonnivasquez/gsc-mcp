import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("both guides are reachable from the homepage and client documentation", async () => {
  const [sitemap, tree, demo, docs, clients] = await Promise.all(
    [
      "public/sitemap.xml",
      "src/routeTree.gen.ts",
      "src/components/product-demo.tsx",
      "src/routes/docs.index.tsx",
      "src/routes/docs.clients.tsx",
    ].map(read),
  );

  for (const path of [
    "/guides/google-search-console-claude",
    "/guides/google-search-console-mcp-comparison",
  ]) {
    assert.equal(sitemap.split(`<loc>https://gscmcp.dev${path}</loc>`).length - 1, 1);
    for (const source of [tree, demo, docs, clients]) assert.ok(source.includes(path), path);
  }
});

test("walkthrough captions and the displayed duration match the fast-start MP4", async () => {
  const [demo, captions, video] = await Promise.all([
    read("src/lib/product-demo.ts"),
    read("public/guides/walkthrough.vtt"),
    readFile(new URL("../public/guides/walkthrough.mp4", import.meta.url)),
  ]);
  const duration = Number(demo.match(/durationSeconds: (\d+)/)?.[1]);
  // The fast-start MP4 has a version 0 movie header with a 32-bit timescale and duration.
  const header = video.indexOf("mvhd");
  assert.ok(header > 0 && header < video.indexOf("mdat"));
  assert.equal(video.readUInt8(header + 4), 0);
  assert.equal(video.readUInt32BE(header + 20) / video.readUInt32BE(header + 16), duration);
  const seconds = (stamp) => stamp.split(":").reduce((acc, part) => 60 * acc + Number(part), 0);
  let end = 0;
  for (const [, from, to] of captions.matchAll(/^([\d:.]+) --> ([\d:.]+)$/gm)) {
    assert.equal(seconds(from), end);
    end = seconds(to);
    assert.ok(end > seconds(from));
  }
  assert.equal(end, duration);
});

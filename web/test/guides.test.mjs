import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { classify } from "../../scripts/ci-changed.mjs";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("guide edits select only Web in CI and preserve runtime checks for mixed changes", async () => {
  const routes = await readdir(new URL("../src/routes/", import.meta.url));
  const assets = await readdir(new URL("../public/guides/", import.meta.url));
  const guides = routes.filter((name) => name.startsWith("guides.")).map((name) => `web/src/routes/${name}`);
  assert.ok(guides.length > 0);
  const files = [
    ...guides,
    ...assets.map((name) => `web/public/guides/${name}`),
    "web/src/components/guide.tsx",
    "web/src/routeTree.gen.ts",
    "web/scripts/generate-sitemap.mjs",
    "web/public/sitemap.xml",
    "web/test/guides.test.mjs",
  ];
  const webOnly = {
    web_changed: true,
    mcp_changed: false,
    bun_changed: false,
    contracts_only: false,
    package_docs: false,
  };
  for (const file of files) assert.deepEqual(classify([file]), webOnly, file);
  assert.deepEqual(classify(files), webOnly);
  assert.deepEqual(classify([...files, "src/cli.ts"]), { ...webOnly, mcp_changed: true, bun_changed: true });
});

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

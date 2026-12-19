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

test("walkthrough captions cover the entire duration advertised in structured data", async () => {
  const [schema, captions] = await Promise.all([
    read("src/lib/structured-data.ts"),
    read("public/guides/walkthrough.vtt"),
  ]);
  const duration = schema.match(/duration: "PT(\d+)M(\d+)S"/);
  assert.ok(duration);
  const seconds = (stamp) => stamp.split(":").reduce((acc, part) => 60 * acc + Number(part), 0);
  let end = 0;
  for (const [, from, to] of captions.matchAll(/^([\d:.]+) --> ([\d:.]+)$/gm)) {
    assert.equal(seconds(from), end);
    end = seconds(to);
    assert.ok(end > seconds(from));
  }
  assert.equal(end, Number(duration[1]) * 60 + Number(duration[2]));
});

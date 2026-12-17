import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { websiteJson } from "../scripts/release-notes.mjs";
import { CLI_VERSION } from "../dist/version.js";

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const json = (path) => JSON.parse(read(path));
const pkg = json("package.json");

test("release versions agree across package, lock, manifest, source and built CLI", () => {
  assert.equal(CLI_VERSION, pkg.version, "rebuild dist before packing");
  assert.equal(json("manifest.json").version, pkg.version);
  const registry = json("server.json");
  assert.equal(registry.version, pkg.version);
  assert.ok(registry.packages.every(entry => entry.version === pkg.version));
  const lock = json("package-lock.json");
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.equal(lock.packages[""].name, pkg.name);
  assert.equal(read("src/version.ts").match(/CLI_VERSION = "([^"]+)"/)[1], pkg.version);
  const website = read("web/src/lib/package-info.ts");
  assert.equal(website.match(/PKG_NAME = "([^"]+)"/)[1], pkg.name);
  assert.equal(website.match(/PKG_VERSION = "([^"]+)"/)[1], pkg.version);
  assert.ok(read("web/scripts/generate-sitemap.mjs").includes('"web/src/lib/package-info.ts"'));
  assert.ok(read("CHANGELOG.md").includes(`## ${pkg.version}\n`));
});

test("Bun workspace metadata names the published package", () => {
  const workspace = read("bun.lock").split('"packages":')[0];
  assert.equal(workspace.match(/"name": "([^"]+)"/)[1], pkg.name);
});

test("website release notes cover every changelog version, newest first", () => {
  const releases = json("web/src/data/releases.json");
  assert.equal(read("web/src/data/releases.json"), websiteJson(read("CHANGELOG.md"), pkg.version),
    "Run npm run notes:sync to refresh the website highlights");
  const versions = [...read("CHANGELOG.md").matchAll(/^## (\d+\.\d+\.\d+)\b/gm)].map(match => match[1]);
  assert.deepEqual(releases.map(release => release.version), versions);
  assert.equal(new Set(versions).size, versions.length);
  assert.equal(versions[0], pkg.version);
  for (const [i, release] of releases.entries()) {
    assert.equal(new Date(release.date).toISOString().slice(0, 10), release.date);
    if (i) assert.ok(release.date <= releases[i - 1].date);
    assert.ok(release.title.trim() && release.changes.length > 0);
    assert.ok(release.changes.every(change => change.trim()));
    assert.equal(typeof release.github, "boolean");
  }
});

// Offline rehearsal only. Supply the published 1.3.2 tarball as the sole argument.
// Build the release and offline pilot in a disposable copy. Never publish these builds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { npmCommand } from "./npm-command.mjs";
import { prepareNotes } from "./release-prepare-notes.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const previous = resolve(process.argv[2]);
const integrity = "p5JgyMfZnetQBk6A/awYhS6wuSqYokSchdLnInSrJfBbiAPXn12rdcq8o7oNsqly1avuwdefe1f87mKqqNjrsA==";
assert.equal(createHash("sha512").update(readFileSync(previous)).digest("base64"), integrity);
const work = mkdtempSync(join(tmpdir(), "gsc-rehearsal-"));
const npm = npmCommand();
const stage = join(work, "stage");
const read = path => readFileSync(path, "utf8");
const link = dir => symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
function replace(path, original, next) {
  const file = join(stage, path);
  const contents = read(file);
  assert.ok(contents.includes(original), path);
  writeFileSync(file, contents.replace(original, next));
}
function unpack(label, tarball) {
  const dir = join(work, label);
  mkdirSync(dir);
  execFileSync("tar", ["-xzf", tarball, "-C", dir, "--strip-components=1"]);
  link(dir);
  return dir;
}
function build(label) {
  execFileSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--preserveSymlinks"], { cwd: stage, stdio:"inherit" });
  const name = execFileSync(npm.command, [...npm.args, "pack", "--silent", "--offline", "--ignore-scripts",
    "--cache", join(work, "cache"), "--pack-destination", work], { cwd: stage, encoding: "utf8" }).trim();
  return unpack(label, join(work, name));
}
function exercise(dir, home, step, custom = false) {
  const env = { HOME:home, USERPROFILE:home, PATH:process.env.PATH, GSC_UPDATE_CHECK:"0", GSC_HISTORY:"1", GSC_EXPORTS:"1",
    GSC_AUTH_MODE:"oauth", GSC_ACCESS_MODE:"readonly", GSC_SCOPES:"readonly" };
  if (custom) env.GSC_DATA_DIR = join(home, "custom data");
  execFileSync(process.execPath, [join(root, "fixtures/upgrade-state.mjs"), step], {cwd:dir, env, stdio:"inherit"});
}
try {
  const old = unpack("previous", previous);
  const pkg = JSON.parse(read(join(root, "package.json")));
  assert.equal(pkg.version,"1.4.0");
  for (const path of ["package.json", "src", "tsconfig.json", ...pkg.files.filter(p=>!p.startsWith("!") && p!=="dist")]) {
    const source = path.split("/*")[0];
    cpSync(join(root, source), join(stage, source), {recursive:true});
  }
  link(stage);
  mkdirSync(join(stage, "web/src/data"), {recursive:true});
  for (const mode of ["sync","check"]) prepareNotes([mode], {cwd:stage});
  const release = build("release");
  replace("src/telemetry/policy.ts","const OFFER_USAGE_SHARING = false;", "const OFFER_USAGE_SHARING = true;");
  const pilot = build("offline-pilot");
  exercise(release, join(work,"no-offer"), "no-offer");
  for (const scenario of ["fresh","existing","custom"]) {
    const home = join(work, scenario);
    mkdirSync(home);
    const run = (dir, step) => exercise(dir, home, step, scenario==="custom");
    run(scenario==="fresh" ? release : old, "seed");
    run(release,"release");
    run(old,"revert");
    run(pilot, "upgrade");
    run(release, "blocked");
    run(old, "rollback");
    run(pilot, "restore");
    console.log(scenario, "passed");
  }
  for (const dir of [old, release]) {
    execFileSync(process.execPath, [join(root,"scripts/measure-mcp.mjs"),dir], {cwd:root,stdio:"inherit"});
  }
} finally {
  rmSync(work, {recursive:true,force:true});
}

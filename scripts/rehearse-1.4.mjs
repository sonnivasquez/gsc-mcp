// Offline rehearsal. Supply the published 1.3.2 tarball and, optionally, a
// verified candidate directory to exercise the exact bytes used for installation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { npmCommand } from "./npm-command.mjs";
import { prepareNotes } from "./release-prepare-notes.mjs";
import { verify, readArchive } from "./release-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assert.ok(process.argv.length === 3 || process.argv.length === 4,
  "Usage: node scripts/rehearse-1.4.mjs <1.3.2.tgz> [candidate-directory]");
const previous = readFileSync(resolve(process.argv[2]));
const integrity = "p5JgyMfZnetQBk6A/awYhS6wuSqYokSchdLnInSrJfBbiAPXn12rdcq8o7oNsqly1avuwdefe1f87mKqqNjrsA==";
assert.equal(createHash("sha512").update(previous).digest("base64"), integrity);
const work = mkdtempSync(join(tmpdir(), "gsc-rehearsal-"));
const npm = npmCommand();
const stage = join(work, "stage");
const read = path => readFileSync(path, "utf8");
const link = dir => symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
function unpack(label, tarball) {
  const dir = join(work, label);
  mkdirSync(dir);
  execFileSync("tar", ["-xzf", "-", "-C", dir, "--strip-components=1"], {input:tarball});
  link(dir);
  return dir;
}
function build(label) {
  execFileSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--preserveSymlinks"], { cwd: stage, stdio:"inherit" });
  const name = execFileSync(npm.command, [...npm.args, "pack", "--silent", "--offline", "--ignore-scripts",
    "--cache", join(work, "cache"), "--pack-destination", work], { cwd: stage, encoding: "utf8" }).trim();
  return unpack(label, readFileSync(join(work, name)));
}
function exercise(dir, home, step, custom = false) {
  const env = { HOME:home, USERPROFILE:home, PATH:process.env.PATH, GSC_UPDATE_CHECK:"0", GSC_HISTORY:"1", GSC_EXPORTS:"1",
    GSC_AUTH_MODE:"oauth", GSC_ACCESS_MODE:"readonly", GSC_SCOPES:"readonly" };
  if (step === "blocked" || step === "no-offer") env.GSC_TELEMETRY = "0";
  if (custom) env.GSC_DATA_DIR = join(home, "custom data");
  execFileSync(process.execPath, [join(root, "fixtures/upgrade-state.mjs"), step], {cwd:dir, env, stdio:"inherit"});
}
function releaseUnderTest() {
  const pkg = JSON.parse(read(join(root, "package.json")));
  assert.equal(pkg.version,"1.4.0");
  if (process.argv[3]) {
    const dir = resolve(process.argv[3]);
    const candidate = verify(dir);
    assert.equal(candidate.version, pkg.version);
    assert.equal(candidate.sourceCommit, execFileSync("git", ["rev-parse", "HEAD"],
      { cwd: root, encoding:"utf8" }).trim(), "Candidate is from another revision");
    const bytes = readFileSync(join(dir, candidate.filename));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), candidate.sha256);
    for (const [file, content] of readArchive(bytes)) {
      assert.ok(content.equals(readFileSync(join(root, file))), "Candidate differs from checkout: " + file);
    }
    console.log("Verified candidate", candidate.sha256);
    return unpack("release", bytes);
  }
  for (const path of ["package.json", "src", "tsconfig.json", ...pkg.files.filter(p=>!p.startsWith("!") && p!=="dist")]) {
    const source = path.split("/*")[0];
    cpSync(join(root, source), join(stage, source), {recursive:true});
  }
  link(stage);
  mkdirSync(join(stage, "web/src/data"), {recursive:true});
  for (const mode of ["sync","check"]) prepareNotes([mode], {cwd:stage});
  return build("release");
}
try {
  const release = releaseUnderTest();
  const old = unpack("previous", previous);
  exercise(release, join(work,"no-offer"), "no-offer");
  for (const scenario of ["fresh","existing","custom"]) {
    const home = join(work, scenario);
    mkdirSync(home);
    const run = (dir, step) => exercise(dir, home, step, scenario==="custom");
    run(scenario==="fresh" ? release : old, "seed");
    run(release, "upgrade");
    run(release, "blocked");
    run(old, "rollback");
    run(release, "restore");
    console.log(scenario, "passed");
  }
  for (const dir of [old, release]) {
    execFileSync(process.execPath, [join(root,"scripts/measure-mcp.mjs"),dir], {cwd:root,stdio:"inherit"});
  }
} finally {
  rmSync(work, {recursive:true,force:true});
}

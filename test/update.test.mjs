import assert from "node:assert/strict";
import test from "node:test";

const { runUpdate } = await import("../dist/update.js");
const { CLI_VERSION } = await import("../dist/version.js");

const installation = { manager: "bun", command: { program: "bun", args: [] }, entrypoint: "fixture" };
const latest = "9.9.9";
const engines = { node: ">=22", bun: ">=1" };
const registryBody = (version, versions = { [version]: { version, engines } }) => async () => ({
  ok: true,
  json: async () => ({ "dist-tags": { latest: version }, versions }),
});

async function captureOutput(argv, deps = {}) {
  const messages = [];
  const { log, error } = console;
  console.log = console.error = (...args) => messages.push(args.join(" "));
  try {
    const code = await runUpdate(argv, {
      registryFetchImpl: async () => assert.fail("unexpected registry lookup"),
      findInstallation: async () => assert.fail("unexpected installation lookup"),
      install: () => assert.fail("unexpected installation"),
      ...deps,
    });
    return { code, output: messages.join("\n") };
  } finally {
    console.log = log;
    console.error = error;
  }
}

test("update help works offline", async () => {
  const { code, output } = await captureOutput(["--help"]);
  assert.equal(code, 0);
  assert.match(output, /--to <version>/);
});

test("update never installs a version equal to or older than the running version", async () => {
  for (const flags of [[], ["--check"]]) {
    const same = await captureOutput(flags, { registryFetchImpl: registryBody(CLI_VERSION) });
    assert.equal(same.code, 0);
    assert.match(same.output, /already up to date/);
    const older = await captureOutput(flags, { registryFetchImpl: registryBody("0.1.0") });
    assert.equal(older.code, 0);
    assert.match(older.output, /ahead of registry latest 0\.1\.0/);
  }
  const target = await captureOutput(["--to", "0.1.0"]);
  assert.equal(target.code, 0);
  assert.match(target.output, /ahead of requested version/);
});

test("update --check offers assisted updates only for verified global installations", async () => {
  for (const found of [undefined, "not-global", installation]) {
    const { code, output } = await captureOutput(["--check"], {
      registryFetchImpl: registryBody(latest), findInstallation: async () => found,
    });
    assert.equal(code, 0);
    assert.ok(output.includes(`installed ${CLI_VERSION}, registry latest ${latest}`));
    assert.equal(output.includes("gsc update --to"), found === installation);
  }
});

test("update installs the checked or explicitly selected version, then reminds users to restart", async () => {
  for (const flags of [[], ["--to", latest]]) {
    let installs = 0;
    const { code, output } = await captureOutput(flags, {
      registryFetchImpl: registryBody(latest),
      findInstallation: async () => installation,
      install: (resolved, { version }) => {
        assert.equal(resolved, installation);
        assert.equal(version, latest);
        installs++;
      },
    });
    assert.equal(code, 0);
    assert.equal(installs, 1);
    assert.match(output, /verified.*restart your MCP client/);
  }
});

test("update refuses to mutate an installation it cannot identify", async () => {
  for (const result of [undefined, "not-global"]) {
    const { code, output } = await captureOutput([], {
      registryFetchImpl: registryBody(latest),
      findInstallation: async () => result,
    });
    assert.equal(code, 1);
    assert.match(output, /could not identify this global installation/);
  }
});

test("update reports installation, verification and concurrency failures", async () => {
  for (const failure of ["install_error", "verify_error", "busy", "changed"]) {
    const { code, output } = await captureOutput(["--to", latest], {
      findInstallation: async () => installation,
      registryFetchImpl: registryBody(latest),
      install: () => failure,
    });
    assert.equal(code, 1);
    assert.ok(output.includes(`update failed (${failure})`));
  }
});

test("update handles registry outages and rejects invalid targets without echoing input", async () => {
  const sentinel = "SENTINEL-PRIVATE";
  const unavailable = await captureOutput([], {
    registryFetchImpl: async () => { throw new Error(`ETIMEDOUT ${sentinel}`); },
  });
  assert.equal(unavailable.code, 1);
  assert.match(unavailable.output, /registry latest unknown \(timeout\)/);
  assert.ok(!unavailable.output.includes(sentinel));
  for (const args of [[`--${sentinel}`], ["--to", sentinel], ["--to", "9.9.9-rc.1"], ["--check", "--to", latest]]) {
    const invalid = await captureOutput(args);
    assert.equal(invalid.code, 2);
    assert.match(invalid.output, /invalid arguments|unknown flag/);
    assert.ok(!invalid.output.includes(sentinel));
  }
});

const versions = {
  "1.4.0": { version: "1.4.0", engines },
  "2.0.0": { version: "2.0.0", engines: { node: ">=24", bun: ">=1.4.2" } },
};
const node22 = { name: "node", version: "22.22.0" };

test("resolve engines from the selected version regardless of latest or package manager", async () => {
  for (const manager of ["npm", "bun"]) {
    for (const [flags, tag, runtime, expected] of [
      [[], "2.0.0", node22, undefined],
      [["--to", "2.0.0"], "1.4.0", node22, undefined],
      [["--to", "1.4.0"], "2.0.0", node22, "1.4.0"],
      [[], "2.0.0", { name: "node", version: "24.0.0" }, "2.0.0"],
      [[], "2.0.0", { name: "bun", version: "1.4.1" }, undefined],
      [[], "2.0.0", { name: "bun", version: "1.4.2" }, "2.0.0"],
    ]) {
      const calls = [];
      let lookups = 0;
      const result = await captureOutput(flags, {
        installedVersion: "1.3.2", runtime,
        registryFetchImpl: async () => {
          lookups++;
          return registryBody(tag, versions)();
        },
        findInstallation: async () => ({ ...installation, manager }),
        install: (found, release) => { calls.push([found.manager, release.version]); },
      });
      assert.equal(lookups, 1);
      assert.equal(result.code, expected ? 0 : 1);
      assert.deepEqual(calls, expected ? [[manager, expected]] : []);
      if (!expected) {
        assert.match(result.output, /Requires (Node 24\.0\.0|Bun 1\.4\.2)/);
        assert.match(result.output, /pin a compatible 1\.x/);
        assert.doesNotMatch(result.output, /updating|gsc update --to/);
      }
    }
  }
});

test("unverifiable requirements cannot authorize a replacement or suggest an update", async () => {
  for (const record of [
    undefined, { version: "2.0.0" }, { version: "1.4.0", engines },
    { version: "2.0.0", name: "other", engines },
    ...[null, 22, ">=22 <24", ">=22.0.0-SENTINEL", ">=022", "*", ">=22 || >=24"]
      .map(node => ({ version: "2.0.0", engines: { node, bun: ">=1" } })),
  ]) {
    for (const flags of [[], ["--to", "2.0.0"], ["--check"]]) {
      const result = await captureOutput(flags, {
        installedVersion: "1.3.2", runtime: node22,
        registryFetchImpl: registryBody("2.0.0", { "2.0.0": record }),
      });
      assert.equal(result.code, flags[0] === "--check" ? 0 : 1);
      assert.match(result.output, /Could not confirm Node compatibility.*node --version/);
      assert.doesNotMatch(result.output, /SENTINEL|gsc update --to/);
    }
  }
});

test("explicit --to fails closed on transport failure and does not expose the error", async () => {
  const result = await captureOutput(["--to", "2.0.0"], {
    installedVersion: "1.3.2",
    registryFetchImpl: async () => { throw Error("SENTINEL"); },
  });
  assert.equal(result.code, 1);
  assert.match(result.output, /requested version 2\.0\.0 unknown/);
  assert.doesNotMatch(result.output, /SENTINEL/);
});

test("the actual launcher determines compatibility even for a Bun-managed package", async () => {
  const bun = !!process.versions.bun;
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  let attempts = 0;
  const result = await captureOutput(["--to", "2.0.0"], {
    installedVersion: "1.3.2", registryFetchImpl: registryBody("1.4.0", {
      "2.0.0": { version: "2.0.0", engines: { node: ">=24", bun: ">=1" } },
    }),
    findInstallation: async () => installation,
    install: () => { attempts++; },
  });
  assert.equal(attempts, bun || nodeMajor >= 24 ? 1 : 0);
  assert.equal(result.code, attempts ? 0 : 1);
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("existing TypeScript consumers retain numeric ranks while positionless results require a guard", () => {
  const result = spawnSync(process.execPath, [
    "node_modules/typescript/bin/tsc", "--noEmit", "--strict", "--skipLibCheck",
    "--target", "es2022", "--module", "node16", "fixtures/gsc-consumer.ts",
  ], { cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8", timeout: 60_000 });
  assert.equal(result.status, 0, result.error?.message ?? (result.stdout + result.stderr));
});

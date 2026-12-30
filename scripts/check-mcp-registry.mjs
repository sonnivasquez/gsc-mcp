// Public reads only. Publishing is a separate, authorized release step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

function checkServer(pkg, server) {
  assert.equal(server.name, pkg.mcpName, "MCP name mismatch");
  assert.equal(server.version, pkg.version, "MCP version mismatch");
  const entries = server.packages.filter(entry => entry.registryType === "npm");
  assert.equal(entries.length, 1, "Expected one npm package");
  const [entry] = entries;
  assert.equal(entry.identifier, pkg.name, "npm identifier mismatch");
  assert.equal(entry.version, pkg.version, "npm version mismatch");
  assert.equal(entry.transport.type, "stdio", "Unexpected transport");
}

export async function checkRegistry(pkg, manifest, request = fetch) {
  assert.ok(pkg.mcpName && pkg.name && pkg.version);
  checkServer(pkg, manifest);
  async function read(url) {
    const response = await request(url, { redirect:"error", signal:AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.json();
  }
  const npm = await read("https://registry.npmjs.org/" + encodeURIComponent(pkg.name) + "/latest");
  assert.equal(npm.name, pkg.name, "Unexpected npm package");
  assert.equal(npm.version, pkg.version, "npm latest differs from the release");
  assert.equal(npm.mcpName, pkg.mcpName, "npm mcpName differs from server.json");
  const base = "https://registry.modelcontextprotocol.io/v0.1/servers/" + encodeURIComponent(pkg.mcpName) + "/versions/";
  for (const version of ["latest", pkg.version]) {
    const result = await read(base + version);
    const meta = result._meta?.["io.modelcontextprotocol.registry/official"];
    if (result.server?.version !== pkg.version) {
      throw new Error(`MCP Registry ${version} is ${result.server?.version}, expected ${pkg.version} from npm`);
    }
    checkServer(pkg, result.server);
    assert.equal(meta?.status, "active", "MCP Registry listing is not active");
    assert.equal(meta?.isLatest, true, "MCP Registry listing is not latest");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const json = file => JSON.parse(readFileSync(new URL("../"+file, import.meta.url), "utf8"));
  const pkg = json("package.json");
  try {
    await checkRegistry(pkg, json("server.json"));
    console.log(`Verified ${pkg.mcpName} ${pkg.version} on npm and MCP Registry (active, latest).`);
  } catch (error) {
    console.error(error.message, error.cause?.code ?? "");
    process.exitCode = 1;
  }
}

// Offline only. Never write keys, dates or private configuration into dist/.
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTrial } from "../dist/telemetry/trial.js";
import { trialManifest } from "../dist/telemetry/distribution.js";

const root = fileURLToPath(new URL("../", import.meta.url));

export function prepareTrial(start, clients) {
  const keys = clients.map(() => randomBytes(32).toString("hex"));
  const seats = clients.map((client, i) => ({
    client, digest: createHash("sha256").update(keys[i]).digest("hex"), revoked: false,
  }));
  const manifest = JSON.stringify({ start, seats });
  if (trialManifest !== null || !parseTrial(manifest)) {
    throw Error("Use a public build, a UTC start (YYYY-MM-DDTHH:mm:ssZ) and two distinct supported clients.");
  }

  const local = join(root, "telemetry", ".local");
  mkdirSync(local, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(local, "trial-"));
  const bundle = join(dir, "client");
  const write = (path, data) => writeFileSync(path, data, { flag:"wx", mode:0o600 });
  mkdirSync(bundle, { mode:0o700 });
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  write(join(bundle, "package.json"), JSON.stringify({ ...pkg, private:true, scripts:{} }, null, 2));
  for (const file of ["package-lock.json","LICENSE","NOTICE","PRIVACY.md"]) {
    cpSync(join(root, file), join(bundle, file));
  }
  // Copy runtime outputs only. Ignore local state, symlinks, stale files and
  // the public selector, even if preparation fails partway through.
  const dist = join(root, "dist");
  cpSync(dist, join(bundle, "dist"), { recursive:true, filter(path) {
    const stat = lstatSync(path);
    const name = relative(dist, path);
    if (stat.isDirectory()) return existsSync(join(root, "src", name));
    return stat.isFile() && name !== join("telemetry", "distribution.js") &&
      name.endsWith(".js") && existsSync(join(root, "src", name.slice(0,-3) + ".ts"));
  } });
  write(join(bundle, "dist", "telemetry", "distribution.js"),
    '"use strict";\nexports.trialManifest = ' + JSON.stringify(manifest) + ';\n');
  write(join(dir, "receiver.json"), manifest);
  for (const [i, client] of clients.entries()) {
    mkdirSync(join(dir, client), { mode:0o700 });
    write(join(dir, client, ".gsc-telemetry.json.trial-key"), keys[i]);
  }
  return dir;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , start, ...clients] = process.argv;
  console.log(prepareTrial(start, clients));
}

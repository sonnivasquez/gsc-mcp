import { createHash, timingSafeEqual } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "../profiles.js";
import { trialManifest } from "./distribution.js";
import { openAt, parseTrial } from "./trial.js";

// Only the explicit null in the public build opts out of trial restrictions.
export const privateBuild = trialManifest !== null;
export const trial = trialManifest === null ? undefined : parseTrial(trialManifest);

// Read again before each dispatch. Removing the file stops local submissions
// without invalidating a participant's separate access and deletion keys.
export function invitation(client?: string) {
  if (!trial || !openAt(trial, Date.now())) return;
  try {
    const file = join(dataDir(), ".gsc-telemetry.json.trial-key");
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== 64 ||
        (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077)))) return;
    const key = readFileSync(file, "utf8");
    if (!/^[a-f0-9]{64}$/.test(key)) return;
    const hash = createHash("sha256").update(key).digest();
    const seat = trial.seats.find(s => timingSafeEqual(hash, Buffer.from(s.digest, "hex")));
    if (seat && !seat.revoked && (!client || client === seat.client)) {
      const scope = createHash("sha256").update(JSON.stringify([trial.from, seat.client, seat.digest])).digest("hex");
      return { key, scope };
    }
  } catch { /* Missing or unsafe invitations never enable a connection. */ }
}

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.trial = exports.privateBuild = void 0;
exports.invitation = invitation;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const profiles_js_1 = require("../profiles.js");
const distribution_js_1 = require("./distribution.js");
const trial_js_1 = require("./trial.js");
// Only the explicit null in the public build opts out of trial restrictions.
exports.privateBuild = distribution_js_1.trialManifest !== null;
exports.trial = distribution_js_1.trialManifest === null ? undefined : (0, trial_js_1.parseTrial)(distribution_js_1.trialManifest);
// Read again before each dispatch. Removing the file stops local submissions
// without invalidating a participant's separate access and deletion keys.
function invitation(client) {
    if (!exports.trial || !(0, trial_js_1.openAt)(exports.trial, Date.now()))
        return;
    try {
        const file = (0, node_path_1.join)((0, profiles_js_1.dataDir)(), ".gsc-telemetry.json.trial-key");
        const stat = (0, node_fs_1.lstatSync)(file);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size !== 64 ||
            (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077))))
            return;
        const key = (0, node_fs_1.readFileSync)(file, "utf8");
        if (!/^[a-f0-9]{64}$/.test(key))
            return;
        const hash = (0, node_crypto_1.createHash)("sha256").update(key).digest();
        const seat = exports.trial.seats.find(s => (0, node_crypto_1.timingSafeEqual)(hash, Buffer.from(s.digest, "hex")));
        if (seat && !seat.revoked && (!client || client === seat.client)) {
            const scope = (0, node_crypto_1.createHash)("sha256").update(JSON.stringify([exports.trial.from, seat.client, seat.digest])).digest("hex");
            return { key, scope };
        }
    }
    catch { /* Missing or unsafe invitations never enable a connection. */ }
}

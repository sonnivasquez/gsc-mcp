"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateRuntime = updateRuntime;
exports.updateBlock = updateBlock;
const client_config_js_1 = require("./client-config.js");
const registry_version_js_1 = require("./registry-version.js");
// Setup, verification and relaunch all use process.execPath. The package
// manager can differ, and Bun's emulated Node version is not a Node launcher.
function updateRuntime() {
    const name = (0, client_config_js_1.currentRuntime)();
    return { name, version: process.versions[name] ?? "" };
}
function updateBlock(release, runtime = updateRuntime(), es = false) {
    const range = release.engines?.[runtime.name];
    const minimum = range?.startsWith(">=") ? range.slice(2) : undefined;
    const valid = (0, registry_version_js_1.isStableVersion)(minimum) && (0, registry_version_js_1.isStableVersion)(runtime.version);
    const label = runtime.name === "node" ? "Node" : "Bun";
    const check = runtime.name + " --version";
    if (valid) {
        const order = (0, registry_version_js_1.compareSemver)(runtime.version, minimum);
        if (order === 0 || order === 1)
            return undefined;
    }
    if (es) {
        const reason = valid
            ? `Requiere ${label} ${minimum} o posterior. Esta sesión usa ${runtime.version}.`
            : `No se pudo confirmar la compatibilidad con ${label}.`;
        return `${reason} Se conserva la instalación. Comprueba ${check} y el ejecutable de tu cliente MCP. Actualiza ${label} o fija una versión 1.x compatible.`;
    }
    const reason = valid
        ? `Requires ${label} ${minimum} or later. This session runs ${runtime.version}.`
        : `Could not confirm ${label} compatibility.`;
    return `${reason} Keeping the installed version. Check ${check} and your MCP client's executable. Upgrade ${label} or pin a compatible 1.x release.`;
}

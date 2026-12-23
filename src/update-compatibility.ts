import { currentRuntime } from "./client-config.js";
import { compareSemver, isStableVersion, type RegistryRelease } from "./registry-version.js";

export interface UpdateRuntime {
  name: "node" | "bun";
  version: string;
}

// Setup, verification and relaunch all use process.execPath. The package
// manager can differ, and Bun's emulated Node version is not a Node launcher.
export function updateRuntime(): UpdateRuntime {
  const name = currentRuntime();
  return { name, version: process.versions[name] ?? "" };
}

export function updateBlock(
  release: RegistryRelease,
  runtime = updateRuntime(),
  es = false,
): string | undefined {
  const range = release.engines?.[runtime.name];
  const minimum = range?.startsWith(">=") ? range.slice(2) : undefined;
  const valid = isStableVersion(minimum) && isStableVersion(runtime.version);
  const label = runtime.name === "node" ? "Node" : "Bun";
  const check = runtime.name + " --version";
  if (valid) {
    const order = compareSemver(runtime.version, minimum);
    if (order === 0 || order === 1) return undefined;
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

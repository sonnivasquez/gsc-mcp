import { spawnSync } from "node:child_process";
import { UPDATE_PACKAGE_SPEC, type RegistryRelease } from "./registry-version.js";
export { UPDATE_PACKAGE_SPEC };
interface Command {
    program: string;
    args: string[];
}
export type GlobalInstallation = {
    command: Command;
    entrypoint: string;
} & ({
    manager: "npm";
    prefix: string;
} | {
    manager: "bun";
});
/** An undefined result leaves room for recovery after an inconclusive probe. */
export declare function findGlobalInstallation(file: string): Promise<GlobalInstallation | "not-global" | undefined>;
type UpdateFailure = "incompatible" | "install_error" | "verify_error" | "busy" | "changed";
export declare function installVersion(installation: GlobalInstallation, release: RegistryRelease, run?: typeof spawnSync): UpdateFailure | undefined;

import { type RegistryRelease } from "./registry-version.js";
export interface UpdateRuntime {
    name: "node" | "bun";
    version: string;
}
export declare function updateRuntime(): UpdateRuntime;
export declare function updateBlock(release: RegistryRelease, runtime?: UpdateRuntime, es?: boolean): string | undefined;

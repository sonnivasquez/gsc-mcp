import type { CountsV1 } from "./contract.js";
type Counts = CountsV1["counts"];
export declare function createCounters(): {
    collect(reserved: Counts): Promise<Counts>;
    shutdown: () => Promise<void>;
};
export {};

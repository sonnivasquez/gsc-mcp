import type { ServeOpts } from "./cli.js";
import { type Receiver } from "./telemetry/session.js";
export declare function serve(opts: ServeOpts, receiver?: Receiver): Promise<void>;

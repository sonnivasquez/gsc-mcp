import { type PromptAdapter } from "../setup/flow.js";
import { type SetupLocale } from "../setup/i18n.js";
import type { Receiver } from "./session.js";
export declare function offerTelemetry(prompt: PromptAdapter, locale: SetupLocale, explicit?: boolean): Promise<void>;
export declare function runTelemetry(args: string[], receiver?: Receiver): Promise<number>;

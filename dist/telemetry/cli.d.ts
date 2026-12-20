import { type PromptAdapter } from "../setup/flow.js";
import { type SetupLocale } from "../setup/i18n.js";
export declare function offerTelemetry(prompt: PromptAdapter, locale: SetupLocale, explicit?: boolean): Promise<void>;
export declare function runTelemetry(args: string[]): Promise<number>;

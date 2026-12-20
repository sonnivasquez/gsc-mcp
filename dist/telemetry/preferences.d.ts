import type { SetupLocale } from "../setup/i18n.js";
export type DeleteRequest = (proof: {
    deletion_secret: string;
}) => Promise<boolean>;
export declare function telemetryBlocked(env?: NodeJS.ProcessEnv): boolean;
export declare function telemetryStatus(): Promise<{
    consent: boolean;
    blocked: boolean;
    pending: boolean;
}>;
export declare function requestConsent(explicit: boolean, locale: SetupLocale, ask: () => Promise<boolean>): Promise<boolean>;
export declare function sessionIdentity(): string | undefined;
export declare function withConsent(id: string, start: (signal: AbortSignal) => Promise<boolean>): Promise<boolean>;
export declare function disableTelemetry(): Promise<void>;
export declare function resetTelemetry(): Promise<void>;
export declare function deleteTelemetry(erase?: DeleteRequest): Promise<"none" | "pending" | "deleted">;

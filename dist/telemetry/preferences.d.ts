import { z } from "zod";
import type { SetupLocale } from "../setup/i18n.js";
import { type CountsV2 } from "./contract.js";
import { type Observation } from "./markers.js";
import { type eraseProof } from "./rights.js";
export declare const NOTICE: number;
export type DeleteRequest = (proof: z.infer<typeof eraseProof>) => Promise<boolean>;
export declare function telemetryBlocked(env?: NodeJS.ProcessEnv): boolean;
export declare function localReceipt(): Promise<{
    endedAt: string | null;
    notice: 1 | 2 | 6 | 5 | 3 | 4;
    locale: "es" | "en";
    acceptedAt: string;
    scope: string;
} | null>;
export declare function telemetryStatus(): Promise<{
    receipt?: {
        notice: 1 | 2 | 6 | 5 | 3 | 4;
        locale: "es" | "en";
        acceptedAt: string;
    } | undefined;
    consent: boolean;
    blocked: boolean;
    pending: boolean;
}>;
export declare function requestConsent(explicit: boolean, locale: SetupLocale, ask: () => Promise<boolean>): Promise<boolean>;
export declare function sessionIdentity(client?: string): string | undefined;
export declare function reserveCounts(id: string, event: Observation, signal?: AbortSignal): Promise<({
    metric: "first_seen";
    period: string;
    origin: "unknown" | "new" | "existing" | "reactivated";
} | {
    metric: "connected_day";
    period: string;
} | {
    metric: "active_day";
    period: string;
} | {
    metric: "active_week";
    period: string;
} | {
    metric: "active_month";
    period: string;
} | {
    metric: "active_client_week";
    period: string;
    client: "cursor" | "codex" | "opencode" | "claude_desktop" | "claude_code" | "vscode" | "other";
} | {
    metric: "active_version_week";
    period: string;
    version: string;
} | {
    metric: "updated_week";
    period: string;
    version: string;
} | {
    metric: "activated_7d";
    period: string;
})[]>;
export declare function withConsent(id: string, start: (signal: AbortSignal, declaration?: CountsV2["consent"]) => Promise<boolean | "unconfirmed">, closed?: AbortSignal): Promise<boolean>;
export declare function accessKeys(): {
    keys: string[];
    legacy: boolean;
};
export declare function disableTelemetry(): Promise<void>;
export declare function resetTelemetry(): Promise<void>;
export declare function deleteTelemetry(erase?: DeleteRequest): Promise<"none" | "pending" | "deleted" | "unconfirmed">;

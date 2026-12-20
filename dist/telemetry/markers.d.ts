import { z } from "zod";
import { client } from "./contract.js";
type Client = z.infer<typeof client>;
export declare const markers: z.ZodObject<{
    connected: z.ZodISODate;
    active: z.ZodOptional<z.ZodISODate>;
    cohort: z.ZodOptional<z.ZodISODate>;
    week: z.ZodString;
    clients: z.ZodArray<z.ZodEnum<{
        cursor: "cursor";
        codex: "codex";
        opencode: "opencode";
        claude_desktop: "claude_desktop";
        claude_code: "claude_code";
        vscode: "vscode";
        other: "other";
    }>>;
    versions: z.ZodArray<z.ZodString>;
    updates: z.ZodArray<z.ZodString>;
    lastVersion: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export type Markers = z.infer<typeof markers>;
export interface Observation {
    connected: boolean;
    success: boolean;
    client: Client;
    version: string;
    origin: "unknown" | "new" | "existing" | "reactivated";
    now: number;
}
export declare function normalizeClient(name?: string): Client;
export declare function advance(previous: Markers | undefined, event: Observation): {
    next: {
        connected: string;
        week: string;
        clients: ("cursor" | "codex" | "opencode" | "claude_desktop" | "claude_code" | "vscode" | "other")[];
        versions: string[];
        updates: string[];
        active?: string | undefined;
        cohort?: string | undefined;
        lastVersion?: string | undefined;
    };
    counts: ({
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
    })[];
} | undefined;
export {};

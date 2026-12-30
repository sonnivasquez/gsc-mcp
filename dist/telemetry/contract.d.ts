import { z } from "zod";
export declare const MAX_COUNTS_BYTES = 2048;
export declare const MAX_COUNTS = 8;
export declare const client: z.ZodEnum<{
    cursor: "cursor";
    codex: "codex";
    opencode: "opencode";
    claude_desktop: "claude_desktop";
    claude_code: "claude_code";
    vscode: "vscode";
    other: "other";
}>;
export declare const version: z.ZodString;
declare const batch: z.ZodObject<{
    schema: z.ZodLiteral<1>;
    installation_id: z.ZodString;
    counts: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        metric: z.ZodLiteral<"first_seen">;
        period: z.ZodString;
        origin: z.ZodEnum<{
            unknown: "unknown";
            new: "new";
            existing: "existing";
            reactivated: "reactivated";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"connected_day">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_day">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_week">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_month">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_client_week">;
        period: z.ZodString;
        client: z.ZodEnum<{
            cursor: "cursor";
            codex: "codex";
            opencode: "opencode";
            claude_desktop: "claude_desktop";
            claude_code: "claude_code";
            vscode: "vscode";
            other: "other";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_version_week">;
        period: z.ZodString;
        version: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"updated_week">;
        period: z.ZodString;
        version: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"activated_7d">;
        period: z.ZodString;
    }, z.core.$strict>], "metric">>;
}, z.core.$strict>;
export declare const PUBLIC_NOTICE = 6;
export declare const declaration: z.ZodObject<{
    notice: z.ZodLiteral<6>;
    language: z.ZodEnum<{
        es: "es";
        en: "en";
    }>;
    action: z.ZodLiteral<"opt_in">;
    accepted_day: z.ZodISODate;
}, z.core.$strict>;
declare const publicBatch: z.ZodObject<{
    installation_id: z.ZodString;
    counts: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        metric: z.ZodLiteral<"first_seen">;
        period: z.ZodString;
        origin: z.ZodEnum<{
            unknown: "unknown";
            new: "new";
            existing: "existing";
            reactivated: "reactivated";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"connected_day">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_day">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_week">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_month">;
        period: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_client_week">;
        period: z.ZodString;
        client: z.ZodEnum<{
            cursor: "cursor";
            codex: "codex";
            opencode: "opencode";
            claude_desktop: "claude_desktop";
            claude_code: "claude_code";
            vscode: "vscode";
            other: "other";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"active_version_week">;
        period: z.ZodString;
        version: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"updated_week">;
        period: z.ZodString;
        version: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        metric: z.ZodLiteral<"activated_7d">;
        period: z.ZodString;
    }, z.core.$strict>], "metric">>;
    schema: z.ZodLiteral<2>;
    consent: z.ZodOptional<z.ZodObject<{
        notice: z.ZodLiteral<6>;
        language: z.ZodEnum<{
            es: "es";
            en: "en";
        }>;
        action: z.ZodLiteral<"opt_in">;
        accepted_day: z.ZodISODate;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type CountsV2 = z.infer<typeof publicBatch>;
export type CountsV1 = z.infer<typeof batch>;
export declare const RETENTION_DAYS = 90;
export declare function consentDeadline(at: number): number;
export declare function isoWeek(ms: number): string;
export declare function parseCountsV1(json: string, now: number, versions: ReadonlySet<string>): CountsV1 | null;
export declare function parseCountsV2(json: string, now: number, versions: ReadonlySet<string>): CountsV2 | null;
export {};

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
export type CountsV1 = z.infer<typeof batch>;
export declare function isoWeek(ms: number): string;
export declare function parseCountsV1(json: string, now: number, publicVersions: ReadonlySet<string>): CountsV1 | null;
export {};

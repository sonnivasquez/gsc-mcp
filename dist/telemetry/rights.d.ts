import { z } from "zod";
export declare const domains: {
    legacy: string;
    access: string;
    installation: string;
};
export declare const readProof: z.ZodObject<{
    access_secret: z.ZodString;
}, z.core.$strict>;
export declare const eraseProof: z.ZodObject<{
    deletion_secret: z.ZodString;
    id_version: z.ZodOptional<z.ZodLiteral<2>>;
}, z.core.$strict>;
export declare const maxRecords = 1024;
export declare const maxReportBytes: number;
export declare const report: z.ZodObject<{
    records: z.ZodArray<z.ZodObject<{
        day: z.ZodISODate;
        metric: z.ZodEnum<{
            first_seen: "first_seen";
            connected_day: "connected_day";
            active_day: "active_day";
            active_week: "active_week";
            active_month: "active_month";
            active_client_week: "active_client_week";
            active_version_week: "active_version_week";
            updated_week: "updated_week";
            activated_7d: "activated_7d";
        }>;
        period: z.ZodUnion<readonly [z.ZodISODate, z.ZodString, z.ZodString]>;
        dimension: z.ZodUnion<readonly [z.ZodLiteral<"">, z.ZodEnum<{
            cursor: "cursor";
            codex: "codex";
            opencode: "opencode";
            claude_desktop: "claude_desktop";
            claude_code: "claude_code";
            vscode: "vscode";
            other: "other";
        }>, z.ZodString]>;
        eligible: z.ZodUnion<readonly [z.ZodLiteral<0>, z.ZodLiteral<1>]>;
    }, z.core.$strict>>;
    consent: z.ZodOptional<z.ZodObject<{
        notice: z.ZodLiteral<6>;
        language: z.ZodEnum<{
            es: "es";
            en: "en";
        }>;
        action: z.ZodLiteral<"opt_in">;
        accepted_day: z.ZodISODate;
        received_day: z.ZodISODate;
    }, z.core.$strict>>;
    first_observation: z.ZodOptional<z.ZodObject<{
        country: z.ZodUnion<readonly [z.ZodLiteral<"unknown">, z.ZodString]>;
        origin: z.ZodEnum<{
            unknown: "unknown";
            new: "new";
            existing: "existing";
            reactivated: "reactivated";
        }>;
    }, z.core.$strict>>;
}, z.core.$strict>;

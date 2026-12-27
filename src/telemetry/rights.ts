import { z } from "zod";
import { client, declaration, version } from "./contract.js";

// Each capability has one purpose. Only the public ID travels with counts.
export const domains = {
  legacy: "gsc-mcp/installation/v1\0",
  access: "gsc-mcp/access/v1\0",
  installation: "gsc-mcp/installation/v2\0",
};
const secret = z.string().regex(/^[0-9a-f]{64}$/);
export const readProof = z.strictObject({ access_secret: secret });
export const eraseProof = z.strictObject({ deletion_secret: secret, id_version: z.literal(2).optional() });

// Both ends validate this exact projection. Never forward raw database rows,
// stored keys, free text, other installations or grouped metrics.
export const maxRecords = 1024;
export const maxReportBytes = 192 * 1024;
const week = z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/);
const mark = z.strictObject({
  day: z.iso.date(),
  metric: z.enum(["first_seen", "connected_day", "active_day", "active_week", "active_month",
    "active_client_week", "active_version_week", "updated_week", "activated_7d"]),
  period: z.union([z.iso.date(), week, z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]),
  dimension: z.union([z.literal(""), client, version]),
  eligible: z.union([z.literal(0), z.literal(1)]),
});
export const report = z.strictObject({
  records: z.array(mark).max(maxRecords),
  consent: declaration.extend({ received_day: z.iso.date() }).optional(),
  first_observation: z.strictObject({
    country: z.union([z.literal("unknown"), z.string().regex(/^[A-Z]{2}$/)]),
    origin: z.enum(["new", "existing", "reactivated", "unknown"]),
  }).optional(),
});

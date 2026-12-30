import { z } from "zod";
import { client } from "./contract.js";

const seat = z.strictObject({
  client: client.exclude(["other"]),
  digest: z.string().length(64).regex(/^[a-f0-9]+$/),
  revoked: z.boolean(),
});
const manifest = z.strictObject({
  start: z.iso.datetime({ precision: 0 }),
  seats: z.tuple([seat, seat]),
});

// Both ends compute the same exclusive deadline. A manifest cannot specify
// a different duration, add a third participant or select a country.
export function parseTrial(raw: string) {
  try {
    const { start, seats } = manifest.parse(JSON.parse(raw));
    const [a, b] = seats;
    const from = Date.parse(start);
    if (!Number.isFinite(from) || a.client === b.client || a.digest === b.digest) return;
    return { from, until: from + 7 * 86_400_000, seats };
  } catch { return; }
}

export type Trial = NonNullable<ReturnType<typeof parseTrial>>;
export function openAt(trial: Trial, now: number) {
  return now >= trial.from && now < trial.until;
}

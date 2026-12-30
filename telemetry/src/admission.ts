import { openAt, parseTrial } from "../../src/telemetry/trial";

export async function admit(req: Request, raw: string) {
  const trial = parseTrial(raw);
  const key = req.headers.get("X-GSC-Invitation") ?? "";
  if (!trial || !openAt(trial, Date.now()) || !/^[a-f0-9]{64}$/.test(key)) return;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const slot = trial.seats.findIndex(seat => {
    const expected = Uint8Array.from(seat.digest.match(/../g)!, hex => parseInt(hex, 16));
    return crypto.subtle.timingSafeEqual(hash, expected);
  });
  const seat = trial.seats[slot];
  if (!seat || seat.revoked) return;
  return { slot, client:seat.client, until:trial.until };
}

export type Admission = NonNullable<Awaited<ReturnType<typeof admit>>>;

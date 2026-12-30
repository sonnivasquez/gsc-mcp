// Local state only. Neither profiles nor environment variables can grant consent.
import { createHash, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { dataDir } from "../profiles.js";
import type { SetupLocale } from "../setup/i18n.js";
import { consentDeadline, PUBLIC_NOTICE, RETENTION_DAYS, type CountsV2 } from "./contract.js";
import { advance, markers, type Observation } from "./markers.js";
import { domains, type eraseProof } from "./rights.js";
import { invitation, privateBuild, trial } from "./invitation.js";

const FILE = privateBuild ? ".gsc-telemetry.json.trial" : ".gsc-telemetry.json";
const RETENTION = RETENTION_DAYS * 86_400_000;
export const NOTICE = privateBuild ? 5 : PUBLIC_NOTICE;
const hex = z.string().length(64).regex(/^[a-f0-9]+$/);
const time = z.number().int().nonnegative();
const choice = {
  notice: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(PUBLIC_NOTICE)]),
  locale: z.enum(["en", "es"]),
  acceptedAt: time,
};
const schema = z.strictObject({
  schema: z.literal(1),
  revision: z.number().int().positive(),
  previouslyEnabled: z.literal(true).optional(),
  // Keep only the last local choice. Never copy identifiers, keys or counters.
  lastReceipt: z.strictObject({ ...choice, notice: z.union([z.literal(5), z.literal(PUBLIC_NOTICE)]), endedAt: time }).optional(),
  active: z.strictObject({
    ...choice,
    secret: hex,
    installation_id: hex,
    trialScope: hex.optional(),
    lastAttempt: time.optional(),
    confirmedDay: z.iso.date().optional(),
    markers: markers.optional(),
  }).nullable(),
  retired: z.array(z.strictObject({
    secret: hex, expiresAt: time, pending: z.boolean(), idVersion: z.literal(2).optional(),
  })),
});
type State = z.infer<typeof schema>;
type Identity = NonNullable<State["active"]>;
function admitted(active: Identity, client?: string) {
  if (!privateBuild) return active.trialScope === undefined;
  return !!active.trialScope && invitation(client)?.scope === active.trialScope;
}
export type DeleteRequest = (proof: z.infer<typeof eraseProof>) => Promise<boolean>;

function digest(domain: string, secret: string): string {
  return createHash("sha256").update(domain, "utf8")
    .update(Buffer.from(secret, "hex")).digest("hex");
}

function deriveId(secret: string, notice: number = NOTICE): string {
  return notice < 4 ? digest(domains.legacy, secret) :
    digest(domains.installation, digest(domains.access, secret));
}

export function telemetryBlocked(env = process.env): boolean {
  return env.GSC_TELEMETRY === "0" || env.GSC_TELEMETRY_DISABLED === "1" || env.DO_NOT_TRACK === "1" ||
    env.OTEL_SDK_DISABLED?.toLowerCase() === "true" ||
    (!!env.CI && !/^(0|false)$/i.test(env.CI));
}

function missing(err: unknown): boolean {
  return (err as NodeJS.ErrnoException)?.code === "ENOENT";
}

function checkDir(dir: string): void {
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || (process.platform !== "win32" &&
      (stat.uid !== process.getuid?.() || (stat.mode & 0o022)))) throw Error("Unsafe data directory");
}

function read(file: string): State | undefined {
  let stat;
  try { stat = fs.lstatSync(file); } catch (err) {
    if (missing(err)) return undefined;
    throw err;
  }
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024 ||
      (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077)))) throw Error("Unsafe preference file");
  const parsed = schema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
  if (!parsed.success) throw Error("Invalid preferences");
  const { active, lastReceipt } = parsed.data;
  if (lastReceipt && (active || lastReceipt.endedAt > Date.now() ||
      lastReceipt.acceptedAt > lastReceipt.endedAt)) throw Error("Invalid local receipt");
  if (active && (deriveId(active.secret, active.notice) !== active.installation_id ||
      active.acceptedAt > Date.now() || (active.lastAttempt ?? 0) > Date.now() ||
      (active.lastAttempt !== undefined && active.lastAttempt < active.acceptedAt))) throw Error("Invalid identity");
  if (parsed.data.retired.some(item => item.expiresAt > Date.now() + RETENTION ||
      item.secret === active?.secret)) throw Error("Invalid deletion key");
  return parsed.data;
}

function idleDeadline(active: Identity): number {
  return !privateBuild && active.notice === PUBLIC_NOTICE
    ? consentDeadline(active.lastAttempt ?? active.acceptedAt)
    : Infinity;
}

function ended(active: Identity): boolean {
  return active.notice !== NOTICE || (!!trial && Date.now() >= trial.until) || Date.now() >= idleDeadline(active);
}

function needsCleanup(state: State): boolean {
  return (!!state.active && ended(state.active)) ||
    (!!state.lastReceipt && state.lastReceipt.endedAt + RETENTION <= Date.now()) ||
    state.retired.some(item => item.expiresAt <= Date.now());
}

// Lock only for the local read/modify/rename. Never wait for input or a
// network response while holding it. A stuck lock denies access.
async function transaction<T>(fn: (state: State | undefined, save: (next: State) => void) => T,
  reset = false, signal?: AbortSignal): Promise<T> {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  checkDir(dir);
  const file = join(dir, FILE);
  const lock = file + ".lock";
  const temp = join(lock, "next");
  for (let tries = 0; ; tries++) {
    signal?.throwIfAborted();
    try { fs.mkdirSync(lock, { mode: 0o700 }); break; }
    catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST" || tries >= 50) throw err;
      await delay(10, undefined, { signal, ref: !signal });
    }
  }
  try {
    let state: State | undefined;
    try { state = read(file); } catch (error) {
      if (!reset) throw error;
    }
    const save = (next: State) => {
      const json = JSON.stringify(next);
      if (json.length > 1024 * 1024) throw Error("Preferences full");
      fs.writeFileSync(temp, json, { flag: "wx", mode: 0o600 });
      fs.renameSync(temp, file);
    };
    if (state && !reset && needsCleanup(state)) {
      // Persist withdrawal under the lock so an older CLI cannot reuse a
      // superseded choice. Keep deletion capability for previous attempts.
      if (state.active && ended(state.active)) {
        const old = state.active;
        state = off(state, Math.min(Date.now(), idleDeadline(old)));
        retire(state, old);
      }
      state.retired = state.retired.filter(item => item.expiresAt > Date.now());
      if (state.lastReceipt && state.lastReceipt.endedAt + RETENTION <= Date.now()) delete state.lastReceipt;
      save(state);
    }
    return fn(state, save);
  } finally {
    try { fs.unlinkSync(temp); } catch { /* already published */ }
    fs.rmdirSync(lock);
  }
}

function off(state?: State, endedAt = Date.now()): State {
  // Earlier notices did not disclose post-withdrawal receipt retention.
  const lastReceipt: State["lastReceipt"] = state?.active && (state.active.notice === 5 || state.active.notice === PUBLIC_NOTICE) ? {
    notice: state.active.notice, locale: state.active.locale, acceptedAt: state.active.acceptedAt, endedAt,
  } : state?.lastReceipt;
  return { schema: 1, revision: (state?.revision ?? 0) + 1, active: null, retired: state?.retired ?? [],
    ...(lastReceipt ? { lastReceipt } : {}),
    ...(state?.active || state?.previouslyEnabled ? { previouslyEnabled: true } : {}) };
}

function snapshot(): State | undefined {
  const dir = dataDir();
  try { checkDir(dir); } catch (err) {
    if (missing(err)) return undefined;
    throw err;
  }
  if (fs.existsSync(join(dir, FILE + ".lock"))) throw Error("Busy");
  return read(join(dir, FILE));
}

async function currentState() {
  const state = snapshot();
  return state && needsCleanup(state) ? transaction(current => current) : state;
}

function receiptFor({ notice, locale, acceptedAt }: Pick<Identity, "notice" | "locale" | "acceptedAt">) {
  return { notice, locale, acceptedAt: new Date(acceptedAt).toISOString() };
}

// An export of the user's own record, not a server attestation or proof of erasure.
export async function localReceipt() {
  const state = await currentState();
  const value = state?.active ?? state?.lastReceipt;
  if (!value) return null;
  return {
    scope: privateBuild ? "trial-directory-usage" : "directory-usage",
    ...receiptFor(value),
    endedAt: state?.lastReceipt ? new Date(state.lastReceipt.endedAt).toISOString() : null,
  };
}

export async function telemetryStatus() {
  const state = await currentState();
  const active = state?.active;
  const pending = state?.retired.some(item => item.pending && item.expiresAt > Date.now()) ?? false;
  const receipt = active ? receiptFor(active) : undefined;
  return { consent: !!active, blocked: telemetryBlocked(), pending, ...(receipt ? { receipt } : {}) };
}

// Reserve one prompt per directory without storing an identifier. Even a
// closed terminal leaves a negative preference. A subsequent disable wins
// over a stale prompt, including when the prompt was opened by another CLI.
export async function requestConsent(explicit: boolean, locale: SetupLocale, ask: () => Promise<boolean>): Promise<boolean> {
  if (telemetryBlocked()) return false;
  const scope = invitation()?.scope;
  if (privateBuild && !scope) return false;
  const ticket = await transaction((state, save) => {
    if (state?.active || (state && !explicit)) return undefined;
    const reserved = off(state);
    save(reserved);
    return reserved.revision;
  });
  if (ticket === undefined || telemetryBlocked() || await ask() !== true) return false;
  return transaction((state, save) => {
    if (!state || state.revision !== ticket || state.active || telemetryBlocked()) return false;
    if (privateBuild && invitation()?.scope !== scope) return false;
    const secret = randomBytes(32).toString("hex");
    delete state.lastReceipt;
    state.active = { notice: NOTICE, locale, acceptedAt: Date.now(), secret, installation_id: deriveId(secret) };
    if (scope) state.active.trialScope = scope;
    state.revision++;
    save(state);
    return true;
  });
}

// Capture only after MCP initialization. A caller must use the same identity
// at dispatch, never adopt a new consent on behalf of an older session.
export function sessionIdentity(client?: string): string | undefined {
  if (telemetryBlocked()) return undefined;
  try {
    const state = snapshot();
    if (state && needsCleanup(state)) {
      void transaction(() => {}).catch(() => {});
    }
    return state?.active && !ended(state.active) && admitted(state.active, client) ? state.active.installation_id : undefined;
  } catch { return undefined; }
}

export async function reserveCounts(id: string, event: Observation, signal?: AbortSignal) {
  if (telemetryBlocked()) return [];
  return transaction((state, save) => {
    if (!state?.active || state.active.installation_id !== id || telemetryBlocked() || !admitted(state.active, event.client)) return [];
    const previous = state.active.markers;
    const change = advance(previous, state.previouslyEnabled ? { ...event, origin: "reactivated" } : event);
    if (!change) return [];
    if (change.counts.length || change.next.lastVersion !== previous?.lastVersion ||
        change.next.cohort !== previous?.cohort) {
      state.active.markers = markers.parse(change.next);
      save(state);
    }
    return change.counts;
  }, false, signal);
}

// Start under the same lock as withdrawal, then release it before waiting
// for I/O. An old session cannot start work under a new identity.
export async function withConsent(id: string, start: (signal: AbortSignal, declaration?: CountsV2["consent"]) => Promise<boolean | "unconfirmed">, closed?: AbortSignal): Promise<boolean> {
  if (telemetryBlocked() || sessionIdentity() !== id) return false;
  const controller = new AbortController();
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const transfer = await transaction((state, save) => {
      if (!state?.active || state.active.installation_id !== id || telemetryBlocked() || !admitted(state.active)) return;
      state.active.lastAttempt = Date.now();
      save(state);
      const { acceptedAt, locale, confirmedDay } = state.active;
      const today = new Date(state.active.lastAttempt).toISOString().slice(0, 10);
      // After the original declaration window only an existing live grant
      // can authorize counts. Do not restore a withdrawn grant from a backup.
      const recent = state.active.lastAttempt < consentDeadline(acceptedAt);
      const declare = !privateBuild && recent && (!confirmedDay || confirmedDay > today ||
        state.active.lastAttempt >= consentDeadline(Date.parse(confirmedDay)));
      return { finished: start(controller.signal, declare ? {
        notice: PUBLIC_NOTICE, language: locale, action: "opt_in",
        accepted_day: new Date(acceptedAt).toISOString().slice(0, 10),
      } : undefined), declare, today, recent };
    }, false, closed);
    if (!transfer) return false;
    timer = setInterval(() => {
      if (sessionIdentity() !== id) controller.abort();
    }, 50);
    timer.unref();
    const ok = await transfer.finished;
    clearInterval(timer);
    if ((ok === true && transfer.declare) || ok === "unconfirmed") {
      await transaction((state, save) => {
        if (state?.active?.installation_id !== id) return;
        if (ok === "unconfirmed" && !privateBuild && !transfer.recent) {
          const next = off(state);
          retire(next, state.active);
          save(next);
          return;
        }
        if (ok === "unconfirmed") delete state.active.confirmedDay;
        else state.active.confirmedDay = transfer.today;
        save(state);
      });
    }
    return ok === true && sessionIdentity() === id;
  } catch {
    controller.abort();
    return false;
  } finally {
    clearInterval(timer);
  }
}

function retire(state: State, active: Identity): void {
  // An identity never used for a transmission has no remote records.
  if (active.lastAttempt === undefined) return;
  const expiresAt = active.lastAttempt + RETENTION;
  if (expiresAt > Date.now()) state.retired.push({
    secret: active.secret, expiresAt, pending: false, ...(active.notice >= 4 ? { idVersion: 2 as const } : {}),
  });
}

// Explicit terminal access can outlive withdrawal. Never return the deletion
// key. Pre-release v1 IDs retain deletion only, with no fallback to raw IDs.
export function accessKeys() {
  if (telemetryBlocked()) throw Error("Blocked");
  const state = snapshot();
  const now = Date.now();
  const keys: string[] = [];
  let legacy = false;
  if (state?.active?.lastAttempt !== undefined && state.active.lastAttempt + RETENTION > now) {
    if (state.active.notice >= 4) keys.push(digest(domains.access, state.active.secret));
    else legacy = true;
  }
  for (const item of state?.retired ?? []) {
    if (item.expiresAt <= now) continue;
    if (item.idVersion === 2) keys.push(digest(domains.access, item.secret));
    else legacy = true;
  }
  return { keys, legacy };
}

export async function disableTelemetry(): Promise<void> {
  await transaction((state, save) => {
    const next = off(state);
    if (state?.active) retire(next, state.active);
    save(next);
  });
}

// Only after the CLI's explicit destructive-action warning.
export async function resetTelemetry(): Promise<void> {
  await transaction((state, save) => save({
    schema: 1, revision: (state?.revision ?? 0) + 1, active: null, retired: [],
  }), true);
}

export async function deleteTelemetry(erase?: DeleteRequest): Promise<"none" | "pending" | "deleted" | "unconfirmed"> {
  const secrets = await transaction((state, save) => {
    const next = off(state);
    if (state?.active) retire(next, state.active);
    for (const item of next.retired) item.pending = true;
    save(next);
    return next.retired.map(({ secret, idVersion }) => ({
      deletion_secret: secret, ...(idVersion ? { id_version: idVersion } : {}),
    }));
  });
  if (!secrets.length) return "none";
  if (!erase || telemetryBlocked()) return "pending";
  let pending = false;
  let unavailable = false;
  for (const proof of secrets) {
    try {
      // Another CLI may have reset the directory or confirmed a later key
      // while this invocation was waiting for a previous request.
      const retained = snapshot()?.retired.find(item => item.secret === proof.deletion_secret);
      if (!retained?.pending || retained.expiresAt <= Date.now()) {
        unavailable = true;
        continue;
      }
      if (telemetryBlocked() || await erase(proof) !== true) {
        pending = true;
        continue;
      }
      await transaction((state, save) => {
        if (!state) return;
        state.retired = state.retired.filter(item => item.secret !== proof.deletion_secret);
        save(state);
      });
    } catch { pending = true; }
  }
  return unavailable ? "unconfirmed" : pending ? "pending" : "deleted";
}

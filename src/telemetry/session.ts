import { countsURL } from "./policy.js";
import { CLI_VERSION } from "../version.js";
import { parseCountsV1, parseCountsV2, type CountsV1 } from "./contract.js";
import { normalizeClient } from "./markers.js";
import { reserveCounts, sessionIdentity, withConsent } from "./preferences.js";
import { invitation, privateBuild, trial } from "./invitation.js";

type Counters = ReturnType<typeof import("./metrics.js").createCounters>;
export type Receiver = (url: string, options: RequestInit) => Promise<Response>;

const versions = new Set([CLI_VERSION]);

async function transmit(receiver: Receiver, id: string, client: string, counts: CountsV1["counts"], closed: AbortSignal) {
  await withConsent(id, async (revoked, consent) => {
    if (closed.aborted) return false;
    const body = JSON.stringify({ schema: privateBuild ? 1 : 2, installation_id: id, consent, counts });
    if (!(privateBuild ? parseCountsV1 : parseCountsV2)(body, Date.now(), versions)) return false;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (privateBuild) {
      const pass = invitation(client);
      if (!pass || !trial || Date.now() >= trial.until) return false;
      headers["X-GSC-Invitation"] = pass.key;
    }
    const signal = AbortSignal.any([closed, revoked, AbortSignal.timeout(1000)]);
    const response = await receiver(countsURL, {
      method: "POST", headers, body,
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
    });
    void response.body?.cancel().catch(() => {});
    // A restored database may lack the declaration. Wait for the next
    // ordinary batch instead of retrying, prompting or sending a new request.
    if (!privateBuild && response.status === 409) return "unconfirmed" as const;
    return response.status === 204;
  }, closed);
}

// Only a session initialized after local consent can submit counts.
export function startSession(receiver: Receiver, clientName?: string) {
  const client = normalizeClient(clientName);
  const id = sessionIdentity(client);
  if (!id) return;
  const closed = new AbortController();
  let counters: Counters | undefined;
  let connected = true;
  let success = false;
  let running = false;
  let scheduled: NodeJS.Immediate | undefined;
  const deadline = trial && setTimeout(close, Math.max(0, trial.until - Date.now())).unref();

  function close() {
    if (closed.signal.aborted) return;
    closed.abort();
    clearTimeout(deadline);
    clearImmediate(scheduled);
    success = connected = false;
    void counters?.shutdown().catch(() => {});
    counters = undefined;
  }

  async function drain(identity: string) {
    scheduled = undefined;
    running = true;
    try {
      if (closed.signal.aborted || sessionIdentity(client) !== identity) return close();
      const event = { connected, success, client, version: CLI_VERSION, origin: "unknown" as const, now: Date.now() };
      connected = success = false;
      const reserved = await reserveCounts(identity, event, closed.signal);
      if (!reserved.length || closed.signal.aborted) return;
      if (!counters) {
        const { createCounters } = await import("./metrics.js");
        if (closed.signal.aborted || sessionIdentity(client) !== identity) return close();
        counters = createCounters();
      }
      const counts = await counters.collect(reserved);
      if (counts.length && !closed.signal.aborted) await transmit(receiver, identity, client, counts, closed.signal);
    } catch {
      // Storage, SDK and network failures must never reach MCP or be retried.
      close();
    } finally {
      running = false;
      if (success) schedule();
    }
  }

  function schedule() {
    if (!running && !scheduled && !closed.signal.aborted) {
      scheduled = setImmediate(() => { void drain(id!); });
      scheduled.unref();
    }
  }
  schedule();
  return {
    success() {
      if (closed.signal.aborted) return;
      success = true;
      schedule();
    },
    close,
  };
}

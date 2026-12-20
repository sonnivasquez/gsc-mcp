import { CLI_VERSION } from "../version.js";
import { parseCountsV1, type CountsV1 } from "./contract.js";
import { normalizeClient } from "./markers.js";
import { reserveCounts, sessionIdentity, withConsent } from "./preferences.js";

type Counters = ReturnType<typeof import("./metrics.js").createCounters>;
export type Receiver = (url: string, options: RequestInit) => Promise<Response>;

const endpoint = "https://telemetry.gscmcp.dev/v1/counts";
const versions = new Set([CLI_VERSION]);

async function transmit(receiver: Receiver, id: string, counts: CountsV1["counts"], closed: AbortSignal) {
  await withConsent(id, async revoked => {
    if (closed.aborted) return false;
    const body = JSON.stringify({ schema: 1, installation_id: id, counts });
    if (!parseCountsV1(body, Date.now(), versions)) return false;
    const signal = AbortSignal.any([closed, revoked, AbortSignal.timeout(1000)]);
    const response = await receiver(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" }, body,
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
    });
    void response.body?.cancel().catch(() => {});
    return response.ok;
  }, closed);
}

// Receiver injection is internal, for isolated tests. The shipped entrypoint
// supplies none until the pilot is approved. No env, CLI or MCP override.
export function startSession(receiver: Receiver, clientName?: string) {
  const id = sessionIdentity();
  if (!id) return;
  const client = normalizeClient(clientName);
  const closed = new AbortController();
  let counters: Counters | undefined;
  let connected = true;
  let success = false;
  let running = false;
  let scheduled: NodeJS.Immediate | undefined;

  function close() {
    if (closed.signal.aborted) return;
    closed.abort();
    clearImmediate(scheduled);
    success = connected = false;
    void counters?.shutdown().catch(() => {});
    counters = undefined;
  }

  async function drain(identity: string) {
    scheduled = undefined;
    running = true;
    try {
      if (closed.signal.aborted || sessionIdentity() !== identity) return close();
      const event = { connected, success, client, version: CLI_VERSION, origin: "unknown" as const, now: Date.now() };
      connected = success = false;
      const reserved = await reserveCounts(identity, event, closed.signal);
      if (!reserved.length || closed.signal.aborted) return;
      if (!counters) {
        const { createCounters } = await import("./metrics.js");
        if (closed.signal.aborted || sessionIdentity() !== identity) return close();
        counters = createCounters();
      }
      const counts = await counters.collect(reserved);
      if (counts.length && !closed.signal.aborted) await transmit(receiver, identity, counts, closed.signal);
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

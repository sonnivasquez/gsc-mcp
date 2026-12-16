import { lookup } from "node:dns/promises";
import * as http from "node:http";
import * as https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Readable } from "node:stream";
import { GscError } from "./gsc/errors.js";

export type ResolveHost = (host: string) => Promise<string[]>;

export const defaultResolveHost: ResolveHost = async (host) =>
  (await lookup(host, { all: true })).map((r) => r.address);

// Non-public networks, including shared, documentation and benchmark space.
// Use the same CIDR matcher on Node and older Bun releases without net.BlockList.
const blockedIPv4 = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/29", "192.0.0.8/32", "192.0.0.170/31", "192.0.2.0/24",
  "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
  "224.0.0.0/3",
].map(cidr => ipaddr.IPv4.parseCIDR(cidr));
const blockedIPv6 = [
  "::/96", "64:ff9b:1::/48", "100::/64", "100:0:0:1::/64",
  "2001:2::/48", "2001:db8::/32", "3fff::/20", "fc00::/7", "fe80::/10", "fec0::/10", "ff00::/8",
].map(cidr => ipaddr.IPv6.parseCIDR(cidr));

function hostName(host: string): string {
  return host.toLowerCase().replace(/^\[|\]$|\.$/g, "");
}

export function isPrivateLiteral(hostOrIp: string): boolean {
  const host = hostName(hostOrIp);
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (!isIP(host)) return false;
  try {
    // process() also unwraps IPv4-mapped IPv6 before applying the CIDRs.
    const address = ipaddr.process(host);
    return address instanceof ipaddr.IPv4
      ? blockedIPv4.some(range => address.match(range))
      : blockedIPv6.some(range => address.match(range));
  } catch {
    // Reject an IP literal if the runtime and the parser disagree.
    return true;
  }
}

async function publicAddresses(url: string, resolveHost: ResolveHost): Promise<string[]> {
  if (!URL.canParse(url)) throw new GscError("UPSTREAM_ERROR", "unparseable URL");
  const parsed = new URL(url);
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new GscError("UPSTREAM_ERROR", "only http/https URLs without credentials may be fetched");
  }
  const host = hostName(parsed.hostname);
  const denied = () => new GscError("UPSTREAM_ERROR", "blocked private host", {
    suggestedAction: "pass a URL on a public host",
  });
  if (isPrivateLiteral(host)) throw denied();
  if (isIP(host)) return [host];

  const unresolved = () => new GscError("UPSTREAM_ERROR", "cannot verify host is public", {
    suggestedAction: "retry with a resolvable public host",
  });
  let addresses: string[];
  try {
    addresses = await resolveHost(host);
  } catch {
    throw unresolved();
  }
  if (!Array.isArray(addresses) || !addresses.length || addresses.some((ip) => !isIP(ip))) throw unresolved();
  if (addresses.some(isPrivateLiteral)) throw denied();
  return [...new Set(addresses)];
}

export async function assertPublicUrl(url: string, resolveHost: ResolveHost = defaultResolveHost): Promise<void> {
  await publicAddresses(url, resolveHost);
}

// Bound even non-cancellable DNS/auth providers; a late completion never starts a fetch.
export async function withAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const stopped = () => { signal.removeEventListener("abort", stopped); reject(new GscError("CANCELLED", "operation aborted")); };
    signal.addEventListener("abort", stopped, { once: true });
    work.then((value) => { signal.removeEventListener("abort", stopped); resolve(value); }, (err) => { signal.removeEventListener("abort", stopped); reject(err); });
    if (signal.aborted) stopped();
  });
}

type CheckedFetch = (url: string, options: {
  addresses: string[];
  redirect: "manual";
  headers: Record<string, string>;
  signal: AbortSignal;
}) => Promise<Response>;

export interface GuardedFetchOpts {
  timeoutMs?: number;
  headers?: Record<string, string>;
  resolveHost?: ResolveHost;
  maxRedirects?: number;
  allowUrl?: (url: string) => boolean;
  /** Injected transport for offline tests. */
  fetchImpl?: CheckedFetch;
  signal?: AbortSignal;
  onRedirect?: (from: string, to: string, status: number) => void;
  beforeRequest?: (url: string) => Promise<void>;
}

export interface GuardedFetchResult {
  response: Response;
  finalUrl: string;
}

// Connect to the checked address, preserving HTTP Host and TLS identity.
// A second DNS lookup after validation would leave the decision unenforced.
const checkedFetch: CheckedFetch = async (url, { addresses, headers, signal }) => {
  const target = new URL(url);
  const host = hostName(target.hostname);
  const tls = target.protocol === "https:";
  for (const address of addresses) {
    signal.throwIfAborted();
    try {
      return await new Promise<Response>((resolve, reject) => {
        const options: https.RequestOptions = {
          hostname: address,
          port: target.port || (tls ? 443 : 80),
          path: target.pathname + target.search,
          headers: { ...headers, Host: target.host, "Accept-Encoding": "identity" },
          ...(tls && !isIP(host) && { servername: host }),
          agent: false,
          signal,
        };
        const request = (tls ? https : http).get(options, (incoming) => {
          try {
            const status = incoming.statusCode ?? 500;
            const fields = new Headers();
            for (const [key, value] of Object.entries(incoming.headers)) {
              if (value !== undefined) fields.set(key, Array.isArray(value) ? value.join(", ") : value);
            }
            const empty = status === 204 || status === 205 || status === 304;
            if (empty) incoming.resume();
            const body = empty ? null : Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
            resolve(new Response(body, { status, headers: fields }));
          } catch (error) {
            incoming.destroy();
            reject(error);
          }
        });
        request.on("error", reject);
      });
    } catch {
      // Try the next address from this same validated DNS answer.
    }
  }
  throw new GscError("UPSTREAM_ERROR", "Could not connect to the public host.");
};

export function discardBody(response: Response): void {
  // Do not wait for a misbehaving stream to acknowledge cancellation.
  if (response.body && !response.body.locked) void response.body.cancel().catch(() => {});
}

async function fetchHop(url: string, opts: GuardedFetchOpts): Promise<Response> {
  if (opts.allowUrl && !opts.allowUrl(url)) {
    throw new GscError("PROPERTY_NOT_ALLOWED", "URL is not in this instance's allowlist.", {
      suggestedAction: "serve with a profile that includes the property, or add it to GSC_SITE_URLS",
    });
  }
  const controller = new AbortController();
  const signal = opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal;
  const timeout = Promise.withResolvers<never>();
  const timer = opts.timeoutMs === undefined ? undefined : setTimeout(() => {
    timeout.reject(new GscError("UPSTREAM_TIMEOUT", "Public host request timed out.", { retryable: true }));
    controller.abort();
  }, opts.timeoutMs);
  try {
    signal.throwIfAborted();
    const addresses = await Promise.race([withAbort(publicAddresses(url, opts.resolveHost ?? defaultResolveHost), opts.signal), timeout.promise]);
    if (opts.beforeRequest) await Promise.race([withAbort(opts.beforeRequest(url), opts.signal), timeout.promise]);
    signal.throwIfAborted();
    return await Promise.race([
      withAbort((opts.fetchImpl ?? checkedFetch)(url, { addresses, redirect: "manual", headers: opts.headers ?? {}, signal }), opts.signal),
      timeout.promise,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function guardedFetch(url: string, opts: GuardedFetchOpts = {}): Promise<GuardedFetchResult> {
  const maxRedirects = opts.maxRedirects ?? 5;
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchHop(current, opts);
    const location = response.headers.get("location");
    if (!location || ![301, 302, 303, 307, 308].includes(response.status)) {
      return { response, finalUrl: current };
    }
    discardBody(response);
    if (hop === maxRedirects) break;
    if (!URL.canParse(location, current)) throw new GscError("UPSTREAM_ERROR", "invalid redirect");
    const target = new URL(location, current).href;
    opts.onRedirect?.(current, target, response.status);
    current = target;
  }
  throw new GscError("UPSTREAM_ERROR", "too many redirects", {
    suggestedAction: `pass a URL that resolves within ${maxRedirects} redirects`,
  });
}

export interface BoundedBodyOptions {
  maxBytes: number;
  timeoutMs: number;
}

// Incrementally reads a response body with byte and body-phase time bounds.
// Content-Length is an early-rejection hint only; streamed accounting enforces
// the cap even when the declaration is missing, malformed, or understated.
export async function readBoundedBody(response: Response, opts: BoundedBodyOptions): Promise<Buffer> {
  const body = response.body;
  if (body === null) return Buffer.alloc(0);
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > 0 && declared > opts.maxBytes) {
    discardBody(response);
    throw new GscError("UPSTREAM_ERROR", `body exceeded ${opts.maxBytes} bytes`);
  }
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  const { promise: timeoutPromise, reject: rejectTimeout } = Promise.withResolvers<never>();
  const timer: NodeJS.Timeout = setTimeout(() => {
    rejectTimeout(new GscError("UPSTREAM_TIMEOUT", `body read exceeded ${opts.timeoutMs}ms`, { retryable: true }));
  }, opts.timeoutMs);
  const cancelReader = (): void => {
    try {
      const p = reader.cancel();
      if (p instanceof Promise) p.catch(() => {});
    } catch {
      // Best-effort cancellation only.
    }
  };
  const readLoop = (async (): Promise<Buffer> => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength === 0) continue;
        if (total + value.byteLength > opts.maxBytes) {
          try {
            const pending = reader.cancel();
            if (pending instanceof Promise) pending.catch(() => {});
          } catch {
            // Best-effort cancellation only.
          }
          throw new GscError("UPSTREAM_ERROR", `body exceeded ${opts.maxBytes} bytes`);
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        total += value.byteLength;
      }
      return Buffer.concat(chunks, total);
    } finally {
      clearTimeout(timer);
      try {
        reader.releaseLock();
      } catch {
        // Suppressed so cleanup cannot mask the primary outcome.
      }
    }
  })();
  try {
    return await Promise.race([readLoop, timeoutPromise]);
  } catch (err) {
    clearTimeout(timer);
    cancelReader();
    throw err;
  }
}

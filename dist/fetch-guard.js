"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.defaultResolveHost = void 0;
exports.isPrivateLiteral = isPrivateLiteral;
exports.assertPublicUrl = assertPublicUrl;
exports.withAbort = withAbort;
exports.discardBody = discardBody;
exports.guardedFetch = guardedFetch;
exports.readBoundedBody = readBoundedBody;
const promises_1 = require("node:dns/promises");
const http = __importStar(require("node:http"));
const https = __importStar(require("node:https"));
const node_net_1 = require("node:net");
const ipaddr_js_1 = __importDefault(require("ipaddr.js"));
const node_stream_1 = require("node:stream");
const errors_js_1 = require("./gsc/errors.js");
const defaultResolveHost = async (host) => (await (0, promises_1.lookup)(host, { all: true })).map((r) => r.address);
exports.defaultResolveHost = defaultResolveHost;
// Non-public networks, including shared, documentation and benchmark space.
// Use the same CIDR matcher on Node and older Bun releases without net.BlockList.
const blockedIPv4 = [
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
    "172.16.0.0/12", "192.0.0.0/29", "192.0.0.8/32", "192.0.0.170/31", "192.0.2.0/24",
    "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
    "224.0.0.0/3",
].map(cidr => ipaddr_js_1.default.IPv4.parseCIDR(cidr));
const blockedIPv6 = [
    "::/96", "64:ff9b:1::/48", "100::/64", "100:0:0:1::/64",
    "2001:2::/48", "2001:db8::/32", "3fff::/20", "fc00::/7", "fe80::/10", "fec0::/10", "ff00::/8",
].map(cidr => ipaddr_js_1.default.IPv6.parseCIDR(cidr));
function hostName(host) {
    return host.toLowerCase().replace(/^\[|\]$|\.$/g, "");
}
function isPrivateLiteral(hostOrIp) {
    const host = hostName(hostOrIp);
    if (host === "localhost" || host.endsWith(".localhost"))
        return true;
    if (!(0, node_net_1.isIP)(host))
        return false;
    try {
        // process() also unwraps IPv4-mapped IPv6 before applying the CIDRs.
        const address = ipaddr_js_1.default.process(host);
        return address instanceof ipaddr_js_1.default.IPv4
            ? blockedIPv4.some(range => address.match(range))
            : blockedIPv6.some(range => address.match(range));
    }
    catch {
        // Reject an IP literal if the runtime and the parser disagree.
        return true;
    }
}
async function publicAddresses(url, resolveHost) {
    if (!URL.canParse(url))
        throw new errors_js_1.GscError("UPSTREAM_ERROR", "unparseable URL");
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw new errors_js_1.GscError("UPSTREAM_ERROR", "only http/https URLs without credentials may be fetched");
    }
    const host = hostName(parsed.hostname);
    const denied = () => new errors_js_1.GscError("UPSTREAM_ERROR", "blocked private host", {
        suggestedAction: "pass a URL on a public host",
    });
    if (isPrivateLiteral(host))
        throw denied();
    if ((0, node_net_1.isIP)(host))
        return [host];
    const unresolved = () => new errors_js_1.GscError("UPSTREAM_ERROR", "cannot verify host is public", {
        suggestedAction: "retry with a resolvable public host",
    });
    let addresses;
    try {
        addresses = await resolveHost(host);
    }
    catch {
        throw unresolved();
    }
    if (!Array.isArray(addresses) || !addresses.length || addresses.some((ip) => !(0, node_net_1.isIP)(ip)))
        throw unresolved();
    if (addresses.some(isPrivateLiteral))
        throw denied();
    return [...new Set(addresses)];
}
async function assertPublicUrl(url, resolveHost = exports.defaultResolveHost) {
    await publicAddresses(url, resolveHost);
}
// Bound even non-cancellable DNS/auth providers; a late completion never starts a fetch.
async function withAbort(work, signal) {
    if (!signal)
        return work;
    return new Promise((resolve, reject) => {
        const stopped = () => { signal.removeEventListener("abort", stopped); reject(new errors_js_1.GscError("CANCELLED", "operation aborted")); };
        signal.addEventListener("abort", stopped, { once: true });
        work.then((value) => { signal.removeEventListener("abort", stopped); resolve(value); }, (err) => { signal.removeEventListener("abort", stopped); reject(err); });
        if (signal.aborted)
            stopped();
    });
}
// Connect to the checked address, preserving HTTP Host and TLS identity.
// A second DNS lookup after validation would leave the decision unenforced.
const checkedFetch = async (url, { addresses, headers, signal }) => {
    const target = new URL(url);
    const host = hostName(target.hostname);
    const tls = target.protocol === "https:";
    for (const address of addresses) {
        signal.throwIfAborted();
        try {
            return await new Promise((resolve, reject) => {
                const options = {
                    hostname: address,
                    port: target.port || (tls ? 443 : 80),
                    path: target.pathname + target.search,
                    headers: { ...headers, Host: target.host, "Accept-Encoding": "identity" },
                    ...(tls && !(0, node_net_1.isIP)(host) && { servername: host }),
                    agent: false,
                    signal,
                };
                const request = (tls ? https : http).get(options, (incoming) => {
                    try {
                        const status = incoming.statusCode ?? 500;
                        const fields = new Headers();
                        for (const [key, value] of Object.entries(incoming.headers)) {
                            if (value !== undefined)
                                fields.set(key, Array.isArray(value) ? value.join(", ") : value);
                        }
                        const empty = status === 204 || status === 205 || status === 304;
                        if (empty)
                            incoming.resume();
                        const body = empty ? null : node_stream_1.Readable.toWeb(incoming);
                        resolve(new Response(body, { status, headers: fields }));
                    }
                    catch (error) {
                        incoming.destroy();
                        reject(error);
                    }
                });
                request.on("error", reject);
            });
        }
        catch {
            // Try the next address from this same validated DNS answer.
        }
    }
    throw new errors_js_1.GscError("UPSTREAM_ERROR", "Could not connect to the public host.");
};
function discardBody(response) {
    // Do not wait for a misbehaving stream to acknowledge cancellation.
    if (response.body && !response.body.locked)
        void response.body.cancel().catch(() => { });
}
async function fetchHop(url, opts) {
    if (opts.allowUrl && !opts.allowUrl(url)) {
        throw new errors_js_1.GscError("PROPERTY_NOT_ALLOWED", "URL is not in this instance's allowlist.", {
            suggestedAction: "serve with a profile that includes the property, or add it to GSC_SITE_URLS",
        });
    }
    const controller = new AbortController();
    const signal = opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal;
    const timeout = Promise.withResolvers();
    const timer = opts.timeoutMs === undefined ? undefined : setTimeout(() => {
        timeout.reject(new errors_js_1.GscError("UPSTREAM_TIMEOUT", "Public host request timed out.", { retryable: true }));
        controller.abort();
    }, opts.timeoutMs);
    try {
        signal.throwIfAborted();
        const addresses = await Promise.race([withAbort(publicAddresses(url, opts.resolveHost ?? exports.defaultResolveHost), opts.signal), timeout.promise]);
        if (opts.beforeRequest)
            await Promise.race([withAbort(opts.beforeRequest(url), opts.signal), timeout.promise]);
        signal.throwIfAborted();
        return await Promise.race([
            withAbort((opts.fetchImpl ?? checkedFetch)(url, { addresses, redirect: "manual", headers: opts.headers ?? {}, signal }), opts.signal),
            timeout.promise,
        ]);
    }
    finally {
        clearTimeout(timer);
    }
}
async function guardedFetch(url, opts = {}) {
    const maxRedirects = opts.maxRedirects ?? 5;
    let current = url;
    for (let hop = 0; hop <= maxRedirects; hop++) {
        const response = await fetchHop(current, opts);
        const location = response.headers.get("location");
        if (!location || ![301, 302, 303, 307, 308].includes(response.status)) {
            return { response, finalUrl: current };
        }
        discardBody(response);
        if (hop === maxRedirects)
            break;
        if (!URL.canParse(location, current))
            throw new errors_js_1.GscError("UPSTREAM_ERROR", "invalid redirect");
        const target = new URL(location, current).href;
        opts.onRedirect?.(current, target, response.status);
        current = target;
    }
    throw new errors_js_1.GscError("UPSTREAM_ERROR", "too many redirects", {
        suggestedAction: `pass a URL that resolves within ${maxRedirects} redirects`,
    });
}
// Incrementally reads a response body with byte and body-phase time bounds.
// Content-Length is an early-rejection hint only; streamed accounting enforces
// the cap even when the declaration is missing, malformed, or understated.
async function readBoundedBody(response, opts) {
    const body = response.body;
    if (body === null)
        return Buffer.alloc(0);
    const declared = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > 0 && declared > opts.maxBytes) {
        discardBody(response);
        throw new errors_js_1.GscError("UPSTREAM_ERROR", `body exceeded ${opts.maxBytes} bytes`);
    }
    const reader = body.getReader();
    const chunks = [];
    let total = 0;
    const { promise: timeoutPromise, reject: rejectTimeout } = Promise.withResolvers();
    const timer = setTimeout(() => {
        rejectTimeout(new errors_js_1.GscError("UPSTREAM_TIMEOUT", `body read exceeded ${opts.timeoutMs}ms`, { retryable: true }));
    }, opts.timeoutMs);
    const cancelReader = () => {
        try {
            const p = reader.cancel();
            if (p instanceof Promise)
                p.catch(() => { });
        }
        catch {
            // Best-effort cancellation only.
        }
    };
    const readLoop = (async () => {
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                if (value.byteLength === 0)
                    continue;
                if (total + value.byteLength > opts.maxBytes) {
                    try {
                        const pending = reader.cancel();
                        if (pending instanceof Promise)
                            pending.catch(() => { });
                    }
                    catch {
                        // Best-effort cancellation only.
                    }
                    throw new errors_js_1.GscError("UPSTREAM_ERROR", `body exceeded ${opts.maxBytes} bytes`);
                }
                chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
                total += value.byteLength;
            }
            return Buffer.concat(chunks, total);
        }
        finally {
            clearTimeout(timer);
            try {
                reader.releaseLock();
            }
            catch {
                // Suppressed so cleanup cannot mask the primary outcome.
            }
        }
    })();
    try {
        return await Promise.race([readLoop, timeoutPromise]);
    }
    catch (err) {
        clearTimeout(timer);
        cancelReader();
        throw err;
    }
}

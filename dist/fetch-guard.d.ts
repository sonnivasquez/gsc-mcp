export type ResolveHost = (host: string) => Promise<string[]>;
export declare const defaultResolveHost: ResolveHost;
export declare function isPrivateLiteral(hostOrIp: string): boolean;
export declare function assertPublicUrl(url: string, resolveHost?: ResolveHost): Promise<void>;
export declare function withAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T>;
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
export declare function discardBody(response: Response): void;
export declare function guardedFetch(url: string, opts?: GuardedFetchOpts): Promise<GuardedFetchResult>;
export interface BoundedBodyOptions {
    maxBytes: number;
    timeoutMs: number;
}
export declare function readBoundedBody(response: Response, opts: BoundedBodyOptions): Promise<Buffer>;
export {};

export declare function tokenDir(): string;
export declare function sessionKey(clientId?: string): {
    clientId: string;
    tier: ScopeTier;
    dir: string;
    file: string;
};
type SessionKey = ReturnType<typeof sessionKey>;
export declare function cachedTokenPath(): string;
export type ScopeTier = "readonly" | "full";
export declare function getScopeTier(): ScopeTier;
export declare function scopesForTier(tier: ScopeTier): string[];
export declare function tokenPath(): string;
interface CachedToken {
    access_token?: string;
    refresh_token?: string;
    expiry_date?: number;
    scope?: string;
    gsc_client_id?: string;
}
export declare const SESSION_MISMATCH = "AUTH_SESSION_MISMATCH: No session matches this OAuth client and access mode. Check the client and GSC_ACCESS_MODE, then run `gsc auth login` for this configuration.";
export declare const SESSION_REQUIRED = "AUTH_REQUIRED: no usable OAuth session cached. Run `gsc auth login` in a terminal.";
export declare const SESSION_EXPIRED = "REAUTH_REQUIRED: the OAuth session cannot be renewed. Run `gsc auth login` in a terminal.";
type SessionState = {
    state: "cached";
    file: string;
    token: CachedToken;
} | {
    state: "missing" | "mismatch" | "invalid";
    file: string;
    token: null;
};
export declare function readSession(key?: {
    clientId: string;
    tier: ScopeTier;
    dir: string;
    file: string;
}): SessionState;
export declare function loadCachedToken(): CachedToken | null;
export declare function clearCachedToken(key?: {
    clientId: string;
    tier: ScopeTier;
    dir: string;
    file: string;
}): boolean;
export declare function credentialsOnly(token: any): any;
export declare function cachedTokenCoversScopes(cachedToken: any, tier?: ScopeTier): boolean;
export declare function cachedTokenSuitable(token: any, clientId: string, tier?: ScopeTier): boolean;
export declare function saveCachedToken(token: CachedToken, key?: {
    clientId: string;
    tier: ScopeTier;
    dir: string;
    file: string;
}): void;
interface OAuthConfig {
    clientId: string;
    clientSecret: string;
}
export declare function getOAuthConfig(): OAuthConfig;
export declare const OAUTH_CALLBACK_HOST = "127.0.0.1";
export declare const OAUTH_CALLBACK_TIMEOUT_MS: number;
export interface LocalCallbackOptions {
    host?: string;
    timeoutMs?: number;
    expectedState?: string;
}
export declare function createLocalCallbackListener(port: number, options?: LocalCallbackOptions): {
    ready: Promise<number>;
    code: Promise<string>;
};
export declare function startLocalCallbackServer(port: number, options?: LocalCallbackOptions): Promise<string>;
export declare function generateCodeVerifier(): string;
export declare function codeChallenge(verifier: string): string;
export declare function sameSession(a: CachedToken | null, b: CachedToken): boolean;
export declare function sessionCredentials(key: SessionKey, clientSecret: string, onRenewal?: () => void): Promise<CachedToken>;
export declare function authenticateWithOAuth(options?: {
    interactive?: boolean;
    force?: boolean;
}): Promise<any>;
export {};

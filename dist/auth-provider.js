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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SITES_LIST_SHAPE_ERROR = exports.SITES_LIST_URL = exports.ServiceAccountProvider = exports.OAuthTokenProvider = void 0;
exports.getAuthProvider = getAuthProvider;
exports.cachedOAuthHint = cachedOAuthHint;
exports.authStatusOffline = authStatusOffline;
exports.parseSitesListBody = parseSitesListBody;
exports.fetchSitesList = fetchSitesList;
exports.authStatusOnline = authStatusOnline;
exports.authLogin = authLogin;
exports.authLogout = authLogout;
exports.authRevoke = authRevoke;
const fs = __importStar(require("node:fs"));
const auth_js_1 = require("./auth.js");
const profiles_js_1 = require("./profiles.js");
const oauth_js_1 = require("./oauth.js");
class OAuthTokenProvider {
    describe() {
        return { mode: "oauth", scopeTier: (0, oauth_js_1.getScopeTier)() };
    }
    async getAccessToken() {
        const { clientId, clientSecret } = (0, oauth_js_1.getOAuthConfig)();
        const cached = await (0, oauth_js_1.sessionCredentials)((0, oauth_js_1.sessionKey)(clientId), clientSecret);
        return cached.access_token;
    }
}
exports.OAuthTokenProvider = OAuthTokenProvider;
class ServiceAccountProvider {
    describe() {
        return { mode: "service_account", scopeTier: (0, oauth_js_1.getScopeTier)() };
    }
    async getAccessToken() {
        const keyFile = process.env.GSC_KEY_FILE;
        if (!keyFile) {
            throw new Error("AUTH_REQUIRED: GSC_KEY_FILE is not set for service_account mode.");
        }
        const scopes = (0, oauth_js_1.scopesForTier)((0, oauth_js_1.getScopeTier)());
        const { google } = await import("googleapis");
        const auth = new google.auth.GoogleAuth({ keyFile, scopes });
        const client = await auth.getClient();
        const token = await client.getAccessToken();
        const access = typeof token === "string" ? token : token?.token;
        if (!access)
            throw new Error("AUTH_REQUIRED: the service account issued no access token.");
        return access;
    }
}
exports.ServiceAccountProvider = ServiceAccountProvider;
let activeOAuthProvider = null;
function getAuthProvider() {
    const mode = (0, auth_js_1.getAuthMode)();
    const generation = (0, profiles_js_1.getActiveInstanceGeneration)();
    if (mode !== "oauth" || generation === null) {
        activeOAuthProvider = null;
        return mode === "oauth" ? new OAuthTokenProvider() : new ServiceAccountProvider();
    }
    const directory = (0, profiles_js_1.dataDir)();
    if (activeOAuthProvider?.generation !== generation || activeOAuthProvider.directory !== directory) {
        activeOAuthProvider = { generation, directory, provider: new OAuthTokenProvider() };
    }
    return activeOAuthProvider.provider;
}
function cachedOAuthHint() {
    try {
        const session = (0, oauth_js_1.readSession)();
        if (session.token)
            return `; OAuth token cached at ${session.file}, set GSC_AUTH_MODE=oauth to use it`;
    }
    catch { /* Service accounts do not require OAuth client configuration. */ }
    return "";
}
function authStatusOffline() {
    const mode = (0, auth_js_1.getAuthMode)();
    if (mode === "service_account") {
        const keyFile = process.env.GSC_KEY_FILE ?? "";
        const present = keyFile !== "" && fs.existsSync(keyFile);
        if (present) {
            return { mode, scopeTier: (0, oauth_js_1.getScopeTier)(), session: "key_file", detail: `key file at ${keyFile}` };
        }
        // `auth login` always mints an OAuth token, but the default mode is
        // service_account: without this hint, `auth status` reports "none" while
        // a valid OAuth session sits cached. Only hint when no key file was
        // chosen (an explicit-but-missing path is a deliberate mode choice).
        const oauthHint = keyFile === "" ? cachedOAuthHint() : "";
        return {
            mode,
            scopeTier: (0, oauth_js_1.getScopeTier)(),
            session: "none",
            detail: `GSC_KEY_FILE is not set or missing${oauthHint}`,
        };
    }
    const session = (0, oauth_js_1.readSession)();
    return {
        mode,
        scopeTier: (0, oauth_js_1.getScopeTier)(),
        session: session.token ? "cached" : "none",
        detail: session.token ? `token cached at ${session.file}`
            : session.state === "mismatch" ? oauth_js_1.SESSION_MISMATCH : "no cached session; run `gsc auth login`",
    };
}
exports.SITES_LIST_URL = "https://www.googleapis.com/webmasters/v3/sites";
/** Stable classification for an unparseable or wrong-shaped 2xx body. */
exports.SITES_LIST_SHAPE_ERROR = "UPSTREAM_SCHEMA_CHANGED: sites.list response shape changed (expected an object with a siteEntry array)";
/**
 * One bounded `sites.list` call through the shared provider. The provider
 * only refreshes a cached session and never opens a browser, so this is
 * safe to reuse in serve-adjacent CLIs such as `doctor --online`. Token
 * failures throw the provider's plain CODE-prefixed Error for the caller
 * to report honestly; non-2xx HTTP statuses are returned, never thrown. A
 * 2xx response that is not JSON or lacks the siteEntry shape throws the
 * stable SITES_LIST_SHAPE_ERROR instead of masquerading as zero sites: a
 * valid empty account answers `{}` while anything else is API failure.
 */
/**
 * Pure shared shape gate for a sites.list response body. Throws the stable
 * SITES_LIST_SHAPE_ERROR on any wrong shape; a valid empty account (`{}`)
 * yields zero sites. Every member is structurally validated, never
 * silently filtered: a member must be a non-array object, an explicitly
 * present siteUrl must be a string, and a present permissionLevel must be
 * a string. Members without a siteUrl (such as {}) still count toward the
 * raw total for backward compatibility but never enter verification
 * entries. No I/O: setup reuses this on its single live response and
 * doctor reuses it on its single online call, so neither issues a second
 * HTTP request for validation.
 */
function parseSitesListBody(body) {
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
        throw new Error(exports.SITES_LIST_SHAPE_ERROR);
    }
    const raw = body.siteEntry;
    if (raw !== undefined && !Array.isArray(raw)) {
        throw new Error(exports.SITES_LIST_SHAPE_ERROR);
    }
    const list = Array.isArray(raw) ? raw : [];
    // Every member is structurally validated, never silently filtered: a
    // member must be a non-array object, an explicitly present siteUrl must
    // be a string, and a present permissionLevel must be a string. Members
    // without a siteUrl (such as {}) still count toward the raw total for
    // backward compatibility but never enter verification entries.
    const entries = [];
    for (const member of list) {
        if (typeof member !== "object" || member === null || Array.isArray(member)) {
            throw new Error(exports.SITES_LIST_SHAPE_ERROR);
        }
        const siteUrl = member.siteUrl;
        if (siteUrl !== undefined && typeof siteUrl !== "string") {
            throw new Error(exports.SITES_LIST_SHAPE_ERROR);
        }
        const permissionLevel = member.permissionLevel;
        if (permissionLevel !== undefined && typeof permissionLevel !== "string") {
            throw new Error(exports.SITES_LIST_SHAPE_ERROR);
        }
        const profile = member.platformProperty;
        let platformProperty;
        if (profile !== undefined) {
            if (!profile || typeof profile !== "object" || !("platform" in profile) || typeof profile.platform !== "string") {
                throw new Error(exports.SITES_LIST_SHAPE_ERROR);
            }
            const handle = "handle" in profile ? profile.handle : undefined;
            if (handle !== undefined && typeof handle !== "string")
                throw new Error(exports.SITES_LIST_SHAPE_ERROR);
            platformProperty = { platform: profile.platform, ...(handle !== undefined ? { handle } : {}) };
        }
        if (siteUrl !== undefined) {
            entries.push({ siteUrl, permissionLevel: permissionLevel ?? "", ...(platformProperty ? { platformProperty } : {}) });
        }
    }
    return { sites: list.length, entries };
}
async function fetchSitesList(provider, fetchImpl = fetch) {
    const token = await provider.getAccessToken();
    const res = await fetchImpl(exports.SITES_LIST_URL, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status < 200 || res.status >= 300) {
        return { status: res.status, sites: 0, entries: [] };
    }
    let body;
    try {
        body = await res.json();
    }
    catch {
        throw new Error(exports.SITES_LIST_SHAPE_ERROR);
    }
    return { status: res.status, ...parseSitesListBody(body) };
}
/**
 * Map an `auth status --online` failure to a trusted stable
 * classification. Only authored in-repo codes (AUTH_REQUIRED,
 * REAUTH_REQUIRED, UPSTREAM_SCHEMA_CHANGED) select fixed detail
 * sentences; arbitrary fetch/provider/JSON error text (paths, tokens,
 * upstreams) never reaches the output.
 */
function classifyAuthStatusError(err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("AUTH_SESSION_MISMATCH:"))
        return oauth_js_1.SESSION_MISMATCH;
    const code = message.match(/^(AUTH_REQUIRED|REAUTH_REQUIRED|UPSTREAM_SCHEMA_CHANGED)\b/)?.[1];
    if (code === "AUTH_REQUIRED") {
        return "No usable Google session (AUTH_REQUIRED). Run `gsc auth login` or check the service-account setup.";
    }
    if (code === "REAUTH_REQUIRED") {
        return "The OAuth session cannot be renewed (REAUTH_REQUIRED). Run `gsc auth login`.";
    }
    if (code === "UPSTREAM_SCHEMA_CHANGED") {
        return "Google answered 200 with an unrecognized sites.list shape (UPSTREAM_SCHEMA_CHANGED); retry later.";
    }
    if (/timeout|timed\s*out|ETIMEDOUT|ECONNABORTED|EAI_AGAIN/i.test(message)) {
        return "Google check timed out (timeout); retry later.";
    }
    return "Google check failed (network_error); retry later.";
}
async function authStatusOnline(fetchImpl = fetch, provider = getAuthProvider()) {
    const base = authStatusOffline();
    let snapshot;
    try {
        snapshot = await fetchSitesList(provider, fetchImpl);
    }
    catch (err) {
        return { ...base, detail: classifyAuthStatusError(err) };
    }
    const res = { status: snapshot.status, ok: snapshot.status >= 200 && snapshot.status < 300 };
    if (res.status === 401) {
        return { ...base, session: "none", detail: "Google rejected the credentials (401). Run `gsc auth login`." };
    }
    if (res.status === 403) {
        return { ...base, detail: "Credentials valid but Search Console API is disabled or no property is shared (403)." };
    }
    if (!res.ok) {
        return { ...base, detail: `Google answered ${res.status}; retry later.` };
    }
    return { ...base, detail: "Google confirmed access.", sites: snapshot.sites };
}
async function authLogin() {
    await (0, oauth_js_1.authenticateWithOAuth)({ interactive: true });
    return `OAuth session cached at ${(0, oauth_js_1.readSession)().file}.`;
}
function authLogout() {
    const key = (0, oauth_js_1.sessionKey)();
    const session = (0, oauth_js_1.readSession)(key);
    if (session.state === "mismatch")
        return "No matching OAuth session to remove. Other sessions were left unchanged.";
    if (!(0, oauth_js_1.clearCachedToken)(key))
        return "No cached OAuth session to remove.";
    return `Cached OAuth session removed from ${session.file}. Service-account mode is unaffected.`;
}
async function authRevoke(confirmed, fetchImpl = fetch) {
    if (!confirmed) {
        throw new Error("Refusing without confirmation: re-run with --yes. Revocation also affects other sessions of the same app.");
    }
    const key = (0, oauth_js_1.sessionKey)();
    const session = (0, oauth_js_1.readSession)(key);
    if (session.state === "mismatch")
        throw new Error(oauth_js_1.SESSION_MISMATCH);
    if (!session.token)
        return "No cached OAuth session; nothing to revoke.";
    const token = session.token.access_token || session.token.refresh_token;
    try {
        const response = await fetchImpl(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" });
        if (!response.ok)
            throw new Error();
    }
    catch {
        throw new Error("Google revocation failed. The local session was preserved.");
    }
    if ((0, oauth_js_1.readSession)(key).token?.refresh_token === session.token.refresh_token)
        (0, oauth_js_1.clearCachedToken)(key);
    return "Session revoked at Google and removed locally. Other grants for this app may also be affected.";
}

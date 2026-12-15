import { forbiddenError, GscError } from "./gsc/errors.js";
import * as fs from "node:fs";
import { getAuthMode } from "./auth.js";
import { dataDir, getActiveInstanceGeneration } from "./profiles.js";
import {
  authenticateWithOAuth,
  clearCachedToken,
  getOAuthConfig,
  getScopeTier,
  type ScopeTier,
  sameSession,
  readSession,
  scopesForTier,
  sessionCredentials,
  sessionKey,
  SESSION_MISMATCH,
} from "./oauth.js";

export interface AuthDescription {
  mode: "service_account" | "oauth";
  scopeTier: "readonly" | "full";
}

// A provider hands out a valid access token for one connection. It never
// returns the token to a tool: H3 adapters consume it internally.
export interface AuthProvider {
  describe(): AuthDescription;
  getAccessToken(onRenewal?: () => void): Promise<string>;
}

// Isolate waiting for credentials from the data-request timer and quota.
// A late SDK response must not launch a Google data request after timeout.
export async function tokenForRequest(provider: AuthProvider, timeoutMs = 15_000, onRenewal?: () => void): Promise<string> {
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(() => timeout.reject(
    new GscError("UPSTREAM_TIMEOUT", "Google authorization timed out.", { retryable: true })
  ), timeoutMs);
  try {
    return await Promise.race([provider.getAccessToken(onRenewal), timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}

export class OAuthTokenProvider implements AuthProvider {
  describe(): AuthDescription {
    return { mode: "oauth", scopeTier: getScopeTier() };
  }

  async getAccessToken(onRenewal?: () => void): Promise<string> {
    const { clientId, clientSecret } = getOAuthConfig();
    const cached = await sessionCredentials(sessionKey(clientId), clientSecret, onRenewal);
    return cached.access_token!;
  }
}

// Only the service-account client consumes this locally configured JSON.
// Read by content, as setup also accepts paths without a .json extension.
export async function serviceAccountClient(keyFile: string, scopes: string[]) {
  const { google } = await import("googleapis");
  try {
    const key = JSON.parse(await fs.promises.readFile(keyFile, "utf8"));
    if (!key || (key.type !== undefined && key.type !== "service_account") ||
        typeof key.client_email !== "string" || !key.client_email.trim() ||
        typeof key.private_key !== "string" || !key.private_key.trim()) {
      throw new Error("Invalid account");
    }
    const client = new google.auth.JWT({ scopes, transporterOptions: { timeout: 15_000, redirect: "error" } });
    client.fromJSON(key);
    return client;
  } catch {
    throw new GscError("AUTH_REQUIRED", "Check the service account JSON configured in GSC_KEY_FILE.");
  }
}

export class ServiceAccountProvider implements AuthProvider {
  // One SDK client per provider, so parallel reads share Google's token cache.
  private account?: { keyFile: string; tier: ScopeTier; client: ReturnType<typeof serviceAccountClient> };

  describe(): AuthDescription {
    return { mode: "service_account", scopeTier: getScopeTier() };
  }

  async getAccessToken(): Promise<string> {
    const keyFile = process.env.GSC_KEY_FILE;
    if (!keyFile) {
      throw new Error("AUTH_REQUIRED: GSC_KEY_FILE is not set for service_account mode.");
    }
    const tier = getScopeTier();
    if (this.account?.keyFile !== keyFile || this.account.tier !== tier) {
      this.account = { keyFile, tier, client: serviceAccountClient(keyFile, scopesForTier(tier)) };
    }
    const account = this.account;
    const client = await account.client.catch((error) => {
      if (this.account === account) this.account = undefined;
      throw error;
    });
    const token = await client.getAccessToken();
    const access = typeof token === "string" ? token : token?.token;
    if (!access) throw new Error("AUTH_REQUIRED: the service account issued no access token.");
    return access;
  }
}

let activeOAuthProvider: { generation: number; directory: string; provider: OAuthTokenProvider } | null = null;

export function getAuthProvider(): AuthProvider {
  const mode = getAuthMode();
  const generation = getActiveInstanceGeneration();
  if (mode !== "oauth" || generation === null) {
    activeOAuthProvider = null;
    return mode === "oauth" ? new OAuthTokenProvider() : new ServiceAccountProvider();
  }
  const directory = dataDir();
  if (activeOAuthProvider?.generation !== generation || activeOAuthProvider.directory !== directory) {
    activeOAuthProvider = { generation, directory, provider: new OAuthTokenProvider() };
  }
  return activeOAuthProvider.provider;
}

// --- Explicit CLI operations (never run from inside serve) ---

export interface AuthStatus {
  mode: "service_account" | "oauth";
  scopeTier: "readonly" | "full";
  session: "none" | "cached" | "key_file";
  detail: string;
}

export function cachedOAuthHint(): string {
  try {
    const session = readSession();
    if (session.token) return `; OAuth token cached at ${session.file}, set GSC_AUTH_MODE=oauth to use it`;
  } catch { /* Service accounts do not require OAuth client configuration. */ }
  return "";
}

export function authStatusOffline(): AuthStatus {
  const mode = getAuthMode();
  if (mode === "service_account") {
    const keyFile = process.env.GSC_KEY_FILE ?? "";
    const present = keyFile !== "" && fs.existsSync(keyFile);
    if (present) {
      return { mode, scopeTier: getScopeTier(), session: "key_file", detail: `key file at ${keyFile}` };
    }
    // `auth login` always mints an OAuth token, but the default mode is
    // service_account: without this hint, `auth status` reports "none" while
    // a valid OAuth session sits cached. Only hint when no key file was
    // chosen (an explicit-but-missing path is a deliberate mode choice).
    const oauthHint = keyFile === "" ? cachedOAuthHint() : "";
    return {
      mode,
      scopeTier: getScopeTier(),
      session: "none",
      detail: `GSC_KEY_FILE is not set or missing${oauthHint}`,
    };
  }
  const session = readSession();
  return {
    mode,
    scopeTier: getScopeTier(),
    session: session.token ? "cached" : "none",
    detail: session.token ? `token cached at ${session.file}`
      : session.state === "mismatch" ? SESSION_MISMATCH : "no cached session; run `gsc auth login`",
  };
}

export const SITES_LIST_URL = "https://www.googleapis.com/webmasters/v3/sites";

export interface SitesListEntry {
  platformProperty?: { platform: string; handle?: string };
  siteUrl: string;
  permissionLevel: string;
}

export interface SitesListSnapshot {
  denial?: string;
  status: number;
  /** Raw siteEntry array length, exactly as Google returned it. */
  sites: number;
  /** Entries with a usable string siteUrl (subset used for verification). */
  entries: SitesListEntry[];
}

/** Stable classification for an unparseable or wrong-shaped 2xx body. */
export const SITES_LIST_SHAPE_ERROR =
  "UPSTREAM_SCHEMA_CHANGED: sites.list response shape changed (expected an object with a siteEntry array)";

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
export function parseSitesListBody(body: unknown): { sites: number; entries: SitesListEntry[] } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error(SITES_LIST_SHAPE_ERROR);
  }
  const raw = (body as { siteEntry?: unknown }).siteEntry;
  if (raw !== undefined && !Array.isArray(raw)) {
    throw new Error(SITES_LIST_SHAPE_ERROR);
  }
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  // Every member is structurally validated, never silently filtered: a
  // member must be a non-array object, an explicitly present siteUrl must
  // be a string, and a present permissionLevel must be a string. Members
  // without a siteUrl (such as {}) still count toward the raw total for
  // backward compatibility but never enter verification entries.
  const entries: SitesListEntry[] = [];
  for (const member of list) {
    if (typeof member !== "object" || member === null || Array.isArray(member)) {
      throw new Error(SITES_LIST_SHAPE_ERROR);
    }
    const siteUrl = (member as { siteUrl?: unknown }).siteUrl;
    if (siteUrl !== undefined && typeof siteUrl !== "string") {
      throw new Error(SITES_LIST_SHAPE_ERROR);
    }
    const permissionLevel = (member as { permissionLevel?: unknown }).permissionLevel;
    if (permissionLevel !== undefined && typeof permissionLevel !== "string") {
      throw new Error(SITES_LIST_SHAPE_ERROR);
    }
    const profile = (member as { platformProperty?: unknown }).platformProperty;
    let platformProperty: SitesListEntry["platformProperty"];
    if (profile !== undefined) {
      if (!profile || typeof profile !== "object" || !("platform" in profile) || typeof profile.platform !== "string") {
        throw new Error(SITES_LIST_SHAPE_ERROR);
      }
      const handle = "handle" in profile ? profile.handle : undefined;
      if (handle !== undefined && typeof handle !== "string") throw new Error(SITES_LIST_SHAPE_ERROR);
      platformProperty = { platform: profile.platform, ...(handle !== undefined ? { handle } : {}) };
    }
    if (siteUrl !== undefined) {
      entries.push({ siteUrl, permissionLevel: permissionLevel ?? "", ...(platformProperty ? { platformProperty } : {}) });
    }
  }
  return { sites: list.length, entries };
}

export async function fetchSitesList(
  provider: AuthProvider,
  fetchImpl: typeof fetch = fetch
): Promise<SitesListSnapshot> {
  const token = await tokenForRequest(provider);
  const res = await fetchImpl(SITES_LIST_URL, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 403) {
    let body: unknown;
    try { body = await res.json(); } catch { /* The status still identifies a denial. */ }
    const error = forbiddenError(body, res.statusText);
    return { status: 403, sites: 0, entries: [], denial: `${error.message} (403). ${error.suggestedAction}` };
  }
  if (res.status < 200 || res.status >= 300) {
    void res.body?.cancel().catch(() => {});
    return { status: res.status, sites: 0, entries: [] };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error(SITES_LIST_SHAPE_ERROR);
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
function classifyAuthStatusError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message.startsWith("AUTH_SESSION_MISMATCH:")) return SESSION_MISMATCH;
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

export async function authStatusOnline(
  fetchImpl: typeof fetch = fetch,
  provider: AuthProvider = getAuthProvider()
): Promise<AuthStatus & { sites?: number }> {
  const base = authStatusOffline();
  let snapshot: SitesListSnapshot;
  try {
    snapshot = await fetchSitesList(provider, fetchImpl);
  } catch (err) {
    return { ...base, detail: classifyAuthStatusError(err) };
  }
  const res = { status: snapshot.status, ok: snapshot.status >= 200 && snapshot.status < 300 };
  if (res.status === 401) {
    return { ...base, session: "none", detail: "Google rejected the credentials (401). Run `gsc auth login`." };
  }
  if (res.status === 403) {
    return { ...base, detail: snapshot.denial ?? "Google denied access (403)." };
  }
  if (!res.ok) {
    return { ...base, detail: `Google answered ${res.status}; retry later.` };
  }
  return { ...base, detail: "Google confirmed access.", sites: snapshot.sites };
}

export async function authLogin(): Promise<string> {
  await authenticateWithOAuth({ interactive: true });
  return `OAuth session cached at ${readSession().file}.`;
}

export function authLogout(): string {
  const key = sessionKey();
  const session = readSession(key);
  if (session.state === "mismatch") return "No matching OAuth session to remove. Other sessions were left unchanged.";
  if (!clearCachedToken(key)) return "No cached OAuth session to remove.";
  return `Cached OAuth session removed from ${session.file}. Service-account mode is unaffected.`;
}

export async function authRevoke(confirmed: boolean, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (!confirmed) {
    throw new Error("Refusing without confirmation: re-run with --yes. Revocation also affects other sessions of the same app.");
  }
  const key = sessionKey();
  const session = readSession(key);
  if (session.state === "mismatch") throw new Error(SESSION_MISMATCH);
  if (!session.token) return "No cached OAuth session; nothing to revoke.";
  const token = session.token.refresh_token!;
  try {
    const result = await fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    void result.body?.cancel().catch(() => {});
    if (result.status !== 200) throw new Error("rejected");
  } catch {
    throw new Error("Google revocation failed. The local session was preserved.");
  }
  const current = readSession(key);
  if (session.file !== current.file || !sameSession(current.token, session.token)) {
    return "Google confirmed revocation. The local session changed during the request and was left untouched.";
  }
  clearCachedToken(key);
  return "Session revoked at Google and removed locally. Other grants for this app may also be affected.";
}

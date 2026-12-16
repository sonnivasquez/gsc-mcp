import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import * as os from "os";
import { createHash, randomBytes } from "node:crypto";
import { EMBEDDED_CLIENT_ID, EMBEDDED_CLIENT_SECRET, embeddedClientAvailable } from "./embedded-client.js";
import { renderCallbackPage } from "./oauth-callback-page.js";
import { resolveAccessPolicy } from "./access.js";

function phrase(parts: readonly string[]): string {
  return parts.join("");
}

const LEGACY_TOKEN_FILE = "oauth-token.json";
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const LOOPBACK_PORT = 3847;

export function tokenDir(): string {
  return process.env.GSC_DATA_DIR ?? path.join(os.homedir(), ".gsc-mcp");
}

// Resolve identity before any asynchronous work. Never derive a path from a raw client ID.
export function sessionKey(clientId = getOAuthConfig().clientId) {
  const tier = getScopeTier();
  const dir = tokenDir();
  const digest = createHash("sha256").update(clientId).digest("hex");
  return { clientId, tier, dir, file: path.join(dir, `oauth-token.${digest}.${tier}.json`) };
}

type SessionKey = ReturnType<typeof sessionKey>;

export function cachedTokenPath(): string {
  return sessionKey().file;
}

export type ScopeTier = "readonly" | "full";

const READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const WEBMASTERS_SCOPE = "https://www.googleapis.com/auth/webmasters";
const INDEXING_SCOPE = "https://www.googleapis.com/auth/indexing";

export function getScopeTier(): ScopeTier {
  return resolveAccessPolicy().scopeTier;
}

export function scopesForTier(tier: ScopeTier): string[] {
  switch (tier) {
    case "readonly":
      return [READONLY_SCOPE];
    case "full":
      return [READONLY_SCOPE, WEBMASTERS_SCOPE, INDEXING_SCOPE];
    default: {
      const unexpected: never = tier;
      return unexpected;
    }
  }
}

export function tokenPath(): string {
  return cachedTokenPath();
}

interface CachedToken {
  access_token?: string;
  refresh_token?: string;
  expiry_date?: number;
  scope?: string;
  gsc_client_id?: string;
}

export const SESSION_MISMATCH = "AUTH_SESSION_MISMATCH: No session matches this OAuth client and access mode. Check the client and GSC_ACCESS_MODE, then run `gsc auth login` for this configuration.";
export const SESSION_REQUIRED = "AUTH_REQUIRED: no usable OAuth session cached. Run `gsc auth login` in a terminal.";
export const SESSION_EXPIRED = "REAUTH_REQUIRED: the OAuth session cannot be renewed. Run `gsc auth login` in a terminal.";

type SessionState =
  | { state: "cached"; file: string; token: CachedToken }
  | { state: "missing" | "mismatch" | "invalid"; file: string; token: null };

function readSessionFile(key: SessionKey, file: string): SessionState {
  let token: CachedToken;
  try {
    token = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return { state: (err as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "invalid", file, token: null };
  }
  if (!token || !cachedTokenSuitable(token, key.clientId, key.tier)) {
    return { state: "mismatch", file, token: null };
  }
  if (typeof token.refresh_token !== "string" || !token.refresh_token) {
    return { state: "invalid", file, token: null };
  }
  return { state: "cached", file, token };
}

export function readSession(key = sessionKey()): SessionState {
  const current = readSessionFile(key, key.file);
  // A corrupt or incompatible scoped file must never resurrect an older grant.
  if (current.state !== "missing") return current;
  const legacy = readSessionFile(key, path.join(key.dir, LEGACY_TOKEN_FILE));
  if (legacy.state !== "missing") return legacy;
  try {
    if (fs.readdirSync(key.dir).some(name => /^oauth-token\.[a-f0-9]{64}\.(readonly|full)\.json$/.test(name))) {
      return { ...current, state: "mismatch" };
    }
  } catch { /* A new installation may have no data directory yet. */ }
  return current;
}

export function loadCachedToken(): CachedToken | null {
  return readSession().token;
}

// A matching legacy copy must not become active again after logout.
export function clearCachedToken(key = sessionKey()): boolean {
  let removed = false;
  for (const file of [path.join(key.dir, LEGACY_TOKEN_FILE), key.file]) {
    if (readSessionFile(key, file).state !== "cached") continue;
    fs.unlinkSync(file);
    removed = true;
  }
  return removed;
}

export function credentialsOnly(token: any): any {
  const copy = { ...token };
  delete copy.gsc_client_id;
  return copy;
}

export function cachedTokenCoversScopes(cachedToken: any, tier = getScopeTier()): boolean {
  const needed = scopesForTier(tier);
  const rawScope = typeof cachedToken?.scope === "string" ? cachedToken.scope : "";
  const granted = rawScope.split(/\s+/).filter(Boolean);
  if (granted.length === 0) return tier === "full";
  if (tier === "readonly" && granted.some((scope: string) => scope === WEBMASTERS_SCOPE || scope === INDEXING_SCOPE)) {
    return false;
  }
  return needed.every((scope) => granted.includes(scope));
}

export function cachedTokenSuitable(token: any, clientId: string, tier = getScopeTier()): boolean {
  const stored = token?.gsc_client_id;
  const matchesClient = typeof stored === "string" && stored.length > 0 && stored === clientId;
  return matchesClient && cachedTokenCoversScopes(token, tier);
}

export function saveCachedToken(token: CachedToken, key = sessionKey()): void {
  if (!cachedTokenSuitable(token, key.clientId, key.tier)) throw new Error(SESSION_MISMATCH);
  if (!token.refresh_token || !token.access_token) throw new Error(SESSION_REQUIRED);
  fs.mkdirSync(key.dir, { recursive: true, mode: PRIVATE_DIR });
  try { fs.chmodSync(key.dir, PRIVATE_DIR); } catch { /* Best effort on Windows. */ }
  const tmp = key.file + "." + randomBytes(12).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(token, null, 2), { mode: PRIVATE_FILE, flag: "wx" });
    fs.renameSync(tmp, key.file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

interface OAuthConfig {
  clientId: string;
  clientSecret: string;
}

function readInstalledClient(secretsFile: string): OAuthConfig {
  let installed: { client_id?: unknown; client_secret?: unknown } | undefined;
  try {
    installed = JSON.parse(fs.readFileSync(secretsFile, "utf8"))?.installed;
  } catch {
    throw new Error("Cannot read the OAuth secrets file. Check GSC_OAUTH_SECRETS_FILE and its JSON format.");
  }
  const clientId = installed?.client_id;
  const clientSecret = installed?.client_secret;
  const idOk = typeof clientId === "string" && clientId.trim().length > 0;
  const secretOk = typeof clientSecret === "string" && clientSecret.trim().length > 0;
  if (!idOk || !secretOk) {
    throw new Error("OAuth secrets file must contain a Desktop installed client.");
  }
  return { clientId, clientSecret };
}

function configuredValue(name: string): string | undefined {
  return process.env[name];
}

export function getOAuthConfig(): OAuthConfig {
  const secretsFile = configuredValue("GSC_OAUTH_SECRETS_FILE");
  if (secretsFile) return readInstalledClient(secretsFile);

  const clientId = configuredValue("GSC_OAUTH_CLIENT_ID");
  const clientSecret = configuredValue("GSC_OAUTH_CLIENT_SECRET");
  if (clientId && clientSecret) return { clientId, clientSecret };

  if (embeddedClientAvailable()) {
    return {
      clientId: EMBEDDED_CLIENT_ID,
      clientSecret: EMBEDDED_CLIENT_SECRET,
    };
  }

  throw new Error(phrase([
    "OAuth credentials not found. Run `gsc setup` ",
    "for guided configuration, or set ",
    "GSC_OAUTH_CLIENT_ID and ",
    "GSC_OAUTH_CLIENT_SECRET, or set ",
    "GSC_OAUTH_SECRETS_FILE to a Google OAuth ",
    "client secrets JSON file.",
  ]));
}

export const OAUTH_CALLBACK_HOST = "127.0.0.1";
export const OAUTH_CALLBACK_TIMEOUT_MS = 10 * 60 * 1000;

export interface LocalCallbackOptions {
  host?: string;
  timeoutMs?: number;
  expectedState?: string;
}

function plainHeaders(): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = {};
  headers["Content-Type"] = "text/plain; charset=utf-8";
  headers["Cache-Control"] = "no-store";
  headers["Referrer-Policy"] = "no-referrer";
  headers["X-Content-Type-Options"] = "nosniff";
  return headers;
}

function browserFailure(): Error & { code: string } {
  const err = new Error(phrase([
    "OAuth authorization failed in the browser. ",
    "Return to the terminal and try again.",
  ])) as Error & { code: string };
  err.code = "OAUTH_BROWSER_AUTHORIZATION_FAILED";
  return err;
}

function languageHeader(req: http.IncomingMessage): string | undefined {
  const header = req.headers["accept-language"];
  return Array.isArray(header) ? header[0] : header;
}

export function createLocalCallbackListener(
  port: number,
  options?: LocalCallbackOptions,
): { ready: Promise<number>; code: Promise<string> } {
  const host = options?.host ?? OAUTH_CALLBACK_HOST;
  const timeoutMs = options?.timeoutMs ?? OAUTH_CALLBACK_TIMEOUT_MS;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let readyResolve!: (actualPort: number) => void;
  let readyReject!: (err: Error) => void;
  let codeResolve!: (code: string) => void;
  let codeReject!: (err: Error) => void;
  const ready = new Promise<number>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  const code = new Promise<string>((resolve, reject) => {
    codeResolve = resolve;
    codeReject = reject;
  });
  ready.catch(() => {});
  code.catch(() => {});

  const stopTimer = (): void => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
  };

  const failBoth = (err: Error): void => {
    if (settled) return;
    settled = true;
    stopTimer();
    readyReject(err);
    codeReject(err);
    server.close();
  };

  const server = http.createServer((req, res) => {
    if (settled) {
      res.writeHead(400, plainHeaders());
      res.end("OAuth flow already settled");
      return;
    }
    const origin = "http://" + host + ":" + String(port);
    const requestPath = req.url || "/";
    // The URL constructor is available on the entire supported Node 22 line.
    let url: URL | undefined;
    try {
      url = new URL(requestPath, origin);
    } catch {
      // Reject a malformed request without settling the pending login.
    }
    if (!url || (options?.expectedState !== undefined && (
      req.method !== "GET" || !requestPath.startsWith("/?") ||
      url.searchParams.getAll("state").length !== 1 || url.searchParams.get("state") !== options.expectedState
    ))) {
      res.writeHead(400, plainHeaders());
      res.end("Invalid OAuth callback");
      return;
    }
    if (url.searchParams.has("error")) {
      settled = true;
      stopTimer();
      const page = renderCallbackPage("error", { acceptLanguage: languageHeader(req) });
      res.writeHead(200, page.headers);
      res.end(page.html);
      const err = browserFailure();
      readyReject(err);
      codeReject(err);
      server.close();
      return;
    }
    const receivedCode = url.searchParams.get("code");
    if (receivedCode) {
      settled = true;
      stopTimer();
      const page = renderCallbackPage("success", { acceptLanguage: languageHeader(req) });
      res.writeHead(200, page.headers);
      res.end(page.html);
      codeResolve(receivedCode);
      server.close();
      return;
    }
    res.writeHead(400, plainHeaders());
    res.end("Missing code parameter");
  });

  server.on("error", (err: Error) => failBoth(err));

  timer = setTimeout(() => {
    failBoth(new Error("OAuth authentication timed out after 10 minutes"));
  }, timeoutMs);
  const unref = (timer as { unref?: () => void }).unref;
  if (typeof unref === "function") unref.call(timer);

  server.listen(port, host, () => {
    const address = server.address();
    const actualPort = typeof address === "object" && address !== null ? address.port : port;
    readyResolve(actualPort);
  });

  return { ready, code };
}

export function startLocalCallbackServer(port: number, options?: LocalCallbackOptions): Promise<string> {
  return createLocalCallbackListener(port, options).code;
}

async function googleAuthLibrary() {
  // Deferred on purpose: importing the SDK at module load breaks credential-free startup.
  return import("googleapis");
}

export function generateCodeVerifier(): string {
  const bytes = randomBytes(64);
  return bytes.toString("base64url");
}

export function codeChallenge(verifier: string): string {
  const digest = createHash("sha256").update(verifier, "ascii");
  return digest.digest("base64url");
}

async function openBrowser(authUrl: string): Promise<void> {
  console.error(phrase([
    "\nOpening browser for Google ",
    "authentication...\nIf the browser ",
    "doesn't open, visit this URL:\n",
    authUrl,
    "\n",
  ]));
  try {
    const opener = await import("open");
    await opener.default(authUrl);
  } catch {
    console.error(phrase([
      "Could not open browser automatically. ",
      "Please visit the URL above.",
    ]));
  }
}

let browserLogin: { file: string; pending: Promise<any> } | undefined;

async function runBrowserAuth(client: any, key: SessionKey): Promise<any> {
  if (browserLogin) {
    if (browserLogin.file !== key.file) throw new Error("Another OAuth login is in progress. Retry when it finishes.");
    return browserLogin.pending;
  }
  const pending = (async () => {
    const codeVerifier = generateCodeVerifier();
    const state = randomBytes(32).toString("base64url");
    const authUrl = client.generateAuthUrl({
      state,
      access_type: "offline",
      scope: scopesForTier(key.tier),
      prompt: "consent",
      code_challenge_method: "S256",
      code_challenge: codeChallenge(codeVerifier),
    });
    const listener = createLocalCallbackListener(LOOPBACK_PORT, { expectedState: state });
    await listener.ready;
    await openBrowser(authUrl);
    const code = await listener.code;
    const { tokens } = await client.getToken({ code, codeVerifier });
    saveCachedToken({ ...tokens, gsc_client_id: key.clientId }, key);
    client.setCredentials(tokens);
    console.error("OAuth authentication successful, token cached");
    return client;
  })();
  browserLogin = { file: key.file, pending };
  try { return await pending; } finally { browserLogin = undefined; }
}

// Keep the session that initiated a renewal alongside the shared promise.
// A new sign-in under the same client and access mode gets its own renewal.
const refreshes = new Map<string, { token: CachedToken; pending: Promise<CachedToken> }>();

export function sameSession(a: CachedToken | null, b: CachedToken): boolean {
  return a !== null && a.refresh_token === b.refresh_token && a.access_token === b.access_token &&
    a.expiry_date === b.expiry_date && a.scope === b.scope && a.gsc_client_id === b.gsc_client_id;
}

async function refreshSession(key: SessionKey, clientSecret: string, cached: CachedToken): Promise<CachedToken> {
  const { google } = await googleAuthLibrary();
  const client = new google.auth.OAuth2({ clientId: key.clientId, clientSecret, transporterOptions: { timeout: 15_000, redirect: "error" } });
  client.setCredentials(credentialsOnly(cached));
  let credentials;
  try {
    const timeout = Promise.withResolvers<never>();
    const timer = setTimeout(() => timeout.reject(new Error(SESSION_EXPIRED)), 15_000);
    try {
      ({ credentials } = await Promise.race([client.refreshAccessToken(), timeout.promise]));
    } finally {
      clearTimeout(timer);
    }
  } catch {
    throw new Error(SESSION_EXPIRED);
  }
  if (!credentials.access_token) throw new Error(SESSION_EXPIRED);
  const merged = {
    ...cached, ...credentials, access_token: credentials.access_token,
    refresh_token: credentials.refresh_token || cached.refresh_token,
    scope: credentials.scope ?? cached.scope,
    expiry_date: credentials.expiry_date ?? cached.expiry_date,
    gsc_client_id: key.clientId,
  };
  // A logout or replacement while Google was responding must win.
  if (!sameSession(readSession(key).token, cached)) throw new Error(SESSION_REQUIRED);
  saveCachedToken(merged, key);
  return merged;
}

// Shared by the REST adapter and SDK clients. A cache hit never loads googleapis.
export async function sessionCredentials(key: SessionKey, clientSecret: string, onRenewal?: () => void): Promise<CachedToken> {
  const session = readSession(key);
  if (session.state === "mismatch") throw new Error(SESSION_MISMATCH);
  const cached = session.token;
  if (!cached) throw new Error(SESSION_REQUIRED);
  if (cached.access_token && cached.expiry_date && cached.expiry_date > Date.now() + 60_000) return cached;
  const existing = refreshes.get(key.file);
  if (existing && sameSession(existing.token, cached)) return existing.pending;
  onRenewal?.();
  const pending = refreshSession(key, clientSecret, cached);
  refreshes.set(key.file, { token: cached, pending });
  try { return await pending; } finally {
    if (refreshes.get(key.file)?.pending === pending) refreshes.delete(key.file);
  }
}

export async function authenticateWithOAuth(options: { interactive?: boolean; force?: boolean } = {}): Promise<any> {
  const { clientId, clientSecret } = getOAuthConfig();
  const key = sessionKey(clientId);
  const { google } = await googleAuthLibrary();
  const client = new google.auth.OAuth2(clientId, clientSecret, `http://127.0.0.1:${LOOPBACK_PORT}`);
  if (!options.force) {
    try {
      client.setCredentials(credentialsOnly(await sessionCredentials(key, clientSecret)));
      return client;
    } catch (err) {
      if (!options.interactive || !(err instanceof Error) ||
          ![SESSION_REQUIRED, SESSION_MISMATCH, SESSION_EXPIRED].includes(err.message)) throw err;
    }
  }
  if (!options.interactive) throw new Error(SESSION_REQUIRED);
  return runBrowserAuth(client, key);
}

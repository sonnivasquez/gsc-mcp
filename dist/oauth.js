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
exports.OAUTH_CALLBACK_TIMEOUT_MS = exports.OAUTH_CALLBACK_HOST = exports.SESSION_EXPIRED = exports.SESSION_REQUIRED = exports.SESSION_MISMATCH = void 0;
exports.tokenDir = tokenDir;
exports.sessionKey = sessionKey;
exports.cachedTokenPath = cachedTokenPath;
exports.getScopeTier = getScopeTier;
exports.scopesForTier = scopesForTier;
exports.tokenPath = tokenPath;
exports.readSession = readSession;
exports.loadCachedToken = loadCachedToken;
exports.clearCachedToken = clearCachedToken;
exports.credentialsOnly = credentialsOnly;
exports.cachedTokenCoversScopes = cachedTokenCoversScopes;
exports.cachedTokenSuitable = cachedTokenSuitable;
exports.saveCachedToken = saveCachedToken;
exports.getOAuthConfig = getOAuthConfig;
exports.createLocalCallbackListener = createLocalCallbackListener;
exports.startLocalCallbackServer = startLocalCallbackServer;
exports.generateCodeVerifier = generateCodeVerifier;
exports.codeChallenge = codeChallenge;
exports.sameSession = sameSession;
exports.sessionCredentials = sessionCredentials;
exports.authenticateWithOAuth = authenticateWithOAuth;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const http = __importStar(require("http"));
const os = __importStar(require("os"));
const node_crypto_1 = require("node:crypto");
const embedded_client_js_1 = require("./embedded-client.js");
const oauth_callback_page_js_1 = require("./oauth-callback-page.js");
const access_js_1 = require("./access.js");
function phrase(parts) {
    return parts.join("");
}
const LEGACY_TOKEN_FILE = "oauth-token.json";
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const LOOPBACK_PORT = 3847;
function tokenDir() {
    return process.env.GSC_DATA_DIR ?? path.join(os.homedir(), ".gsc-mcp");
}
// Resolve identity before any asynchronous work. Never derive a path from a raw client ID.
function sessionKey(clientId = getOAuthConfig().clientId) {
    const tier = getScopeTier();
    const dir = tokenDir();
    const digest = (0, node_crypto_1.createHash)("sha256").update(clientId).digest("hex");
    return { clientId, tier, dir, file: path.join(dir, `oauth-token.${digest}.${tier}.json`) };
}
function cachedTokenPath() {
    return sessionKey().file;
}
const READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const WEBMASTERS_SCOPE = "https://www.googleapis.com/auth/webmasters";
const INDEXING_SCOPE = "https://www.googleapis.com/auth/indexing";
function getScopeTier() {
    return (0, access_js_1.resolveAccessPolicy)().scopeTier;
}
function scopesForTier(tier) {
    switch (tier) {
        case "readonly":
            return [READONLY_SCOPE];
        case "full":
            return [READONLY_SCOPE, WEBMASTERS_SCOPE, INDEXING_SCOPE];
        default: {
            const unexpected = tier;
            return unexpected;
        }
    }
}
function tokenPath() {
    return cachedTokenPath();
}
exports.SESSION_MISMATCH = "AUTH_SESSION_MISMATCH: No session matches this OAuth client and access mode. Check the client and GSC_ACCESS_MODE, then run `gsc auth login` for this configuration.";
exports.SESSION_REQUIRED = "AUTH_REQUIRED: no usable OAuth session cached. Run `gsc auth login` in a terminal.";
exports.SESSION_EXPIRED = "REAUTH_REQUIRED: the OAuth session cannot be renewed. Run `gsc auth login` in a terminal.";
function readSessionFile(key, file) {
    let token;
    try {
        token = JSON.parse(fs.readFileSync(file, "utf8"));
    }
    catch (err) {
        return { state: err.code === "ENOENT" ? "missing" : "invalid", file, token: null };
    }
    if (!token || !cachedTokenSuitable(token, key.clientId, key.tier)) {
        return { state: "mismatch", file, token: null };
    }
    if (typeof token.refresh_token !== "string" || !token.refresh_token) {
        return { state: "invalid", file, token: null };
    }
    return { state: "cached", file, token };
}
function readSession(key = sessionKey()) {
    const current = readSessionFile(key, key.file);
    // A corrupt or incompatible scoped file must never resurrect an older grant.
    if (current.state !== "missing")
        return current;
    const legacy = readSessionFile(key, path.join(key.dir, LEGACY_TOKEN_FILE));
    if (legacy.state !== "missing")
        return legacy;
    try {
        if (fs.readdirSync(key.dir).some(name => /^oauth-token\.[a-f0-9]{64}\.(readonly|full)\.json$/.test(name))) {
            return { ...current, state: "mismatch" };
        }
    }
    catch { /* A new installation may have no data directory yet. */ }
    return current;
}
function loadCachedToken() {
    return readSession().token;
}
// A matching legacy copy must not become active again after logout.
function clearCachedToken(key = sessionKey()) {
    let removed = false;
    for (const file of [path.join(key.dir, LEGACY_TOKEN_FILE), key.file]) {
        if (readSessionFile(key, file).state !== "cached")
            continue;
        fs.unlinkSync(file);
        removed = true;
    }
    return removed;
}
function credentialsOnly(token) {
    const copy = { ...token };
    delete copy.gsc_client_id;
    return copy;
}
function cachedTokenCoversScopes(cachedToken, tier = getScopeTier()) {
    const needed = scopesForTier(tier);
    const rawScope = typeof cachedToken?.scope === "string" ? cachedToken.scope : "";
    const granted = rawScope.split(/\s+/).filter(Boolean);
    if (granted.length === 0)
        return tier === "full";
    if (tier === "readonly" && granted.some((scope) => scope === WEBMASTERS_SCOPE || scope === INDEXING_SCOPE)) {
        return false;
    }
    return needed.every((scope) => granted.includes(scope));
}
function cachedTokenSuitable(token, clientId, tier = getScopeTier()) {
    const stored = token?.gsc_client_id;
    const matchesClient = typeof stored === "string" && stored.length > 0 && stored === clientId;
    return matchesClient && cachedTokenCoversScopes(token, tier);
}
function saveCachedToken(token, key = sessionKey()) {
    if (!cachedTokenSuitable(token, key.clientId, key.tier))
        throw new Error(exports.SESSION_MISMATCH);
    if (!token.refresh_token || !token.access_token)
        throw new Error(exports.SESSION_REQUIRED);
    fs.mkdirSync(key.dir, { recursive: true, mode: PRIVATE_DIR });
    try {
        fs.chmodSync(key.dir, PRIVATE_DIR);
    }
    catch { /* Best effort on Windows. */ }
    const tmp = key.file + "." + (0, node_crypto_1.randomBytes)(12).toString("hex") + ".tmp";
    try {
        fs.writeFileSync(tmp, JSON.stringify(token, null, 2), { mode: PRIVATE_FILE, flag: "wx" });
        fs.renameSync(tmp, key.file);
    }
    finally {
        fs.rmSync(tmp, { force: true });
    }
}
function readInstalledClient(secretsFile) {
    let installed;
    try {
        installed = JSON.parse(fs.readFileSync(secretsFile, "utf8"))?.installed;
    }
    catch {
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
function configuredValue(name) {
    return process.env[name];
}
function getOAuthConfig() {
    const secretsFile = configuredValue("GSC_OAUTH_SECRETS_FILE");
    if (secretsFile)
        return readInstalledClient(secretsFile);
    const clientId = configuredValue("GSC_OAUTH_CLIENT_ID");
    const clientSecret = configuredValue("GSC_OAUTH_CLIENT_SECRET");
    if (clientId && clientSecret)
        return { clientId, clientSecret };
    if ((0, embedded_client_js_1.embeddedClientAvailable)()) {
        return {
            clientId: embedded_client_js_1.EMBEDDED_CLIENT_ID,
            clientSecret: embedded_client_js_1.EMBEDDED_CLIENT_SECRET,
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
exports.OAUTH_CALLBACK_HOST = "127.0.0.1";
exports.OAUTH_CALLBACK_TIMEOUT_MS = 10 * 60 * 1000;
function plainHeaders() {
    const headers = {};
    headers["Content-Type"] = "text/plain; charset=utf-8";
    headers["Cache-Control"] = "no-store";
    headers["Referrer-Policy"] = "no-referrer";
    headers["X-Content-Type-Options"] = "nosniff";
    return headers;
}
function browserFailure() {
    const err = new Error(phrase([
        "OAuth authorization failed in the browser. ",
        "Return to the terminal and try again.",
    ]));
    err.code = "OAUTH_BROWSER_AUTHORIZATION_FAILED";
    return err;
}
function languageHeader(req) {
    const header = req.headers["accept-language"];
    return Array.isArray(header) ? header[0] : header;
}
function createLocalCallbackListener(port, options) {
    const host = options?.host ?? exports.OAUTH_CALLBACK_HOST;
    const timeoutMs = options?.timeoutMs ?? exports.OAUTH_CALLBACK_TIMEOUT_MS;
    let settled = false;
    let timer;
    let readyResolve;
    let readyReject;
    let codeResolve;
    let codeReject;
    const ready = new Promise((resolve, reject) => {
        readyResolve = resolve;
        readyReject = reject;
    });
    const code = new Promise((resolve, reject) => {
        codeResolve = resolve;
        codeReject = reject;
    });
    ready.catch(() => { });
    code.catch(() => { });
    const stopTimer = () => {
        if (timer === undefined)
            return;
        clearTimeout(timer);
        timer = undefined;
    };
    const failBoth = (err) => {
        if (settled)
            return;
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
        let url;
        try {
            url = new URL(requestPath, origin);
        }
        catch {
            // Reject a malformed request without settling the pending login.
        }
        if (!url || (options?.expectedState !== undefined && (req.method !== "GET" || !requestPath.startsWith("/?") ||
            url.searchParams.getAll("state").length !== 1 || url.searchParams.get("state") !== options.expectedState))) {
            res.writeHead(400, plainHeaders());
            res.end("Invalid OAuth callback");
            return;
        }
        if (url.searchParams.has("error")) {
            settled = true;
            stopTimer();
            const page = (0, oauth_callback_page_js_1.renderCallbackPage)("error", { acceptLanguage: languageHeader(req) });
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
            const page = (0, oauth_callback_page_js_1.renderCallbackPage)("success", { acceptLanguage: languageHeader(req) });
            res.writeHead(200, page.headers);
            res.end(page.html);
            codeResolve(receivedCode);
            server.close();
            return;
        }
        res.writeHead(400, plainHeaders());
        res.end("Missing code parameter");
    });
    server.on("error", (err) => failBoth(err));
    timer = setTimeout(() => {
        failBoth(new Error("OAuth authentication timed out after 10 minutes"));
    }, timeoutMs);
    const unref = timer.unref;
    if (typeof unref === "function")
        unref.call(timer);
    server.listen(port, host, () => {
        const address = server.address();
        const actualPort = typeof address === "object" && address !== null ? address.port : port;
        readyResolve(actualPort);
    });
    return { ready, code };
}
function startLocalCallbackServer(port, options) {
    return createLocalCallbackListener(port, options).code;
}
async function googleAuthLibrary() {
    // Deferred on purpose: importing the SDK at module load breaks credential-free startup.
    return import("googleapis");
}
function generateCodeVerifier() {
    const bytes = (0, node_crypto_1.randomBytes)(64);
    return bytes.toString("base64url");
}
function codeChallenge(verifier) {
    const digest = (0, node_crypto_1.createHash)("sha256").update(verifier, "ascii");
    return digest.digest("base64url");
}
async function openBrowser(authUrl) {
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
    }
    catch {
        console.error(phrase([
            "Could not open browser automatically. ",
            "Please visit the URL above.",
        ]));
    }
}
let browserLogin;
async function runBrowserAuth(client, key) {
    if (browserLogin) {
        if (browserLogin.file !== key.file)
            throw new Error("Another OAuth login is in progress. Retry when it finishes.");
        return browserLogin.pending;
    }
    const pending = (async () => {
        const codeVerifier = generateCodeVerifier();
        const state = (0, node_crypto_1.randomBytes)(32).toString("base64url");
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
    try {
        return await pending;
    }
    finally {
        browserLogin = undefined;
    }
}
// Keep the session that initiated a renewal alongside the shared promise.
// A new sign-in under the same client and access mode gets its own renewal.
const refreshes = new Map();
function sameSession(a, b) {
    return a !== null && a.refresh_token === b.refresh_token && a.access_token === b.access_token &&
        a.expiry_date === b.expiry_date && a.scope === b.scope && a.gsc_client_id === b.gsc_client_id;
}
async function refreshSession(key, clientSecret, cached) {
    const { google } = await googleAuthLibrary();
    const client = new google.auth.OAuth2({ clientId: key.clientId, clientSecret, transporterOptions: { timeout: 15_000, redirect: "error" } });
    client.setCredentials(credentialsOnly(cached));
    let credentials;
    try {
        const timeout = Promise.withResolvers();
        const timer = setTimeout(() => timeout.reject(new Error(exports.SESSION_EXPIRED)), 15_000);
        try {
            ({ credentials } = await Promise.race([client.refreshAccessToken(), timeout.promise]));
        }
        finally {
            clearTimeout(timer);
        }
    }
    catch {
        throw new Error(exports.SESSION_EXPIRED);
    }
    if (!credentials.access_token)
        throw new Error(exports.SESSION_EXPIRED);
    const merged = {
        ...cached, ...credentials, access_token: credentials.access_token,
        refresh_token: credentials.refresh_token || cached.refresh_token,
        scope: credentials.scope ?? cached.scope,
        expiry_date: credentials.expiry_date ?? cached.expiry_date,
        gsc_client_id: key.clientId,
    };
    // A logout or replacement while Google was responding must win.
    if (!sameSession(readSession(key).token, cached))
        throw new Error(exports.SESSION_REQUIRED);
    saveCachedToken(merged, key);
    return merged;
}
// Shared by the REST adapter and SDK clients. A cache hit never loads googleapis.
async function sessionCredentials(key, clientSecret, onRenewal) {
    const session = readSession(key);
    if (session.state === "mismatch")
        throw new Error(exports.SESSION_MISMATCH);
    const cached = session.token;
    if (!cached)
        throw new Error(exports.SESSION_REQUIRED);
    if (cached.access_token && cached.expiry_date && cached.expiry_date > Date.now() + 60_000)
        return cached;
    const existing = refreshes.get(key.file);
    if (existing && sameSession(existing.token, cached))
        return existing.pending;
    onRenewal?.();
    const pending = refreshSession(key, clientSecret, cached);
    refreshes.set(key.file, { token: cached, pending });
    try {
        return await pending;
    }
    finally {
        if (refreshes.get(key.file)?.pending === pending)
            refreshes.delete(key.file);
    }
}
async function authenticateWithOAuth(options = {}) {
    const { clientId, clientSecret } = getOAuthConfig();
    const key = sessionKey(clientId);
    const { google } = await googleAuthLibrary();
    const client = new google.auth.OAuth2(clientId, clientSecret, `http://127.0.0.1:${LOOPBACK_PORT}`);
    if (!options.force) {
        try {
            client.setCredentials(credentialsOnly(await sessionCredentials(key, clientSecret)));
            return client;
        }
        catch (err) {
            if (!options.interactive || !(err instanceof Error) ||
                ![exports.SESSION_REQUIRED, exports.SESSION_MISMATCH, exports.SESSION_EXPIRED].includes(err.message))
                throw err;
        }
    }
    if (!options.interactive)
        throw new Error(exports.SESSION_REQUIRED);
    return runBrowserAuth(client, key);
}

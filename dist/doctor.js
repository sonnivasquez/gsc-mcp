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
exports.ALLOW_ALL_DISPLAY = exports.ALLOWLIST_ERROR_DETAIL = exports.DOCTOR_USAGE = exports.CLI_VERSION = exports.REGISTRY_VERSION_CACHE_TTL_MS = exports.REGISTRY_VERSION_CACHE_FILE = void 0;
exports.runDoctor = runDoctor;
exports.runDoctorLocal = runDoctorLocal;
exports.runDoctorOnline = runDoctorOnline;
const catalog_js_1 = require("./gsc/catalog.js");
const fs = __importStar(require("node:fs"));
const profiles_js_1 = require("./profiles.js");
const client_config_js_1 = require("./client-config.js");
const update_install_js_1 = require("./update-install.js");
const update_compatibility_js_1 = require("./update-compatibility.js");
const registry_version_js_1 = require("./registry-version.js");
var registry_version_js_2 = require("./registry-version.js");
Object.defineProperty(exports, "REGISTRY_VERSION_CACHE_FILE", { enumerable: true, get: function () { return registry_version_js_2.REGISTRY_VERSION_CACHE_FILE; } });
Object.defineProperty(exports, "REGISTRY_VERSION_CACHE_TTL_MS", { enumerable: true, get: function () { return registry_version_js_2.REGISTRY_VERSION_CACHE_TTL_MS; } });
const oauth_js_1 = require("./oauth.js");
const access_js_1 = require("./access.js");
const auth_provider_js_1 = require("./auth-provider.js");
const version_js_1 = require("./version.js");
Object.defineProperty(exports, "CLI_VERSION", { enumerable: true, get: function () { return version_js_1.CLI_VERSION; } });
exports.DOCTOR_USAGE = `
Usage: gsc doctor [--online]

Offline by default: reads local state only, never touches the network and
never prints secret material (paths and booleans, not contents).

  --online    Opt into bounded Google checks: exactly one sites.list call
              through the shared provider (cached session refresh only,
              never a browser prompt), plus selected-property and tool
              catalog verification and an npm release check. Omit it to stay offline.
  --help      Show this help
`.trim();
/**
 * Stable sanitized allowlist diagnostic. The parser's raw error echoes the
 * offending property value, so doctor reports only this fixed sentence in
 * both offline and online JSON.
 */
exports.ALLOWLIST_ERROR_DETAIL = 'invalid GSC_SITE_URLS (allowlist_error): expected a JSON string array or legacy comma-separated list of sc-domain:... / sc-creator-profile:... / http(s):// identifiers, or "all" alone for every current + future property; re-run setup to reconfigure';
/** Explicit allow-all display: never enumerates properties. */
exports.ALLOW_ALL_DISPLAY = "all (explicit opt-in)";
// Offline by default: reads local state only, never touches the network and
// never prints secret material (paths and booleans, not contents).
function runDoctor(manager) {
    const runtime = (0, update_compatibility_js_1.updateRuntime)();
    const source = manager === "not-global" ? "not global (npx, plugin or local path)" :
        manager ? `global ${manager}` : "unknown";
    const checks = [
        { id: "runtime", ok: true, detail: `${runtime.name} ${runtime.version} on ${process.platform}-${process.arch}` },
        { id: "installation", ok: true, detail: `GSC MCP ${version_js_1.CLI_VERSION}, manager: ${source}` },
        { id: "launcher", ok: true, detail: `Setup command: ${JSON.stringify([process.execPath, (0, client_config_js_1.packageEntrypointPath)(), "serve"])}. Check existing clients separately.` },
    ];
    const mode = process.env.GSC_AUTH_MODE?.toLowerCase() === "oauth" ? "oauth" : "service_account";
    checks.push({ id: "auth_mode", ok: true, detail: mode });
    // Single centralized allowlist parser (profiles.envAllowlist): JSON-first,
    // legacy-compatible. A bad value is reported as a failing check with a
    // stable sanitized diagnostic instead of throwing, so doctor never throws
    // and always reports a complete check list. The parser's raw message is
    // never interpolated: it echoes the offending property value.
    let allowlist = [];
    let allowlistInvalid = false;
    try {
        allowlist = (0, profiles_js_1.envAllowlist)();
    }
    catch {
        allowlistInvalid = true;
    }
    checks.push({
        id: "site_urls",
        ok: !allowlistInvalid && allowlist.length > 0,
        detail: allowlistInvalid
            ? exports.ALLOWLIST_ERROR_DETAIL
            : (0, profiles_js_1.isAllowAllAllowlist)(allowlist)
                ? exports.ALLOW_ALL_DISPLAY
                : allowlist.length > 0
                    ? `${allowlist.length} configured`
                    : "GSC_SITE_URLS is empty",
    });
    checks.push({
        id: "allowlist",
        ok: allowlist.length > 0,
        detail: allowlistInvalid
            ? exports.ALLOWLIST_ERROR_DETAIL
            : (0, profiles_js_1.isAllowAllAllowlist)(allowlist)
                ? `sites: ${exports.ALLOW_ALL_DISPLAY}`
                : allowlist.length > 0
                    ? `${allowlist.length} properties enforced on this instance`
                    : "empty: serve would reject every property tool call until configured",
    });
    try {
        const access = (0, access_js_1.resolveAccessPolicy)();
        const source = access.source === "canonical"
            ? `GSC_ACCESS_MODE=${access.scopeTier}`
            : `legacy configuration; scope ${access.scopeTier}`;
        checks.push({
            id: "write_ops", ok: true,
            detail: `Google write ops ${access.writesEnabled ? "ENABLED" : "disabled"} (${source})`,
        });
    }
    catch {
        checks.push({ id: "write_ops", ok: false, detail: access_js_1.INVALID_ACCESS_MODE });
    }
    if (mode === "service_account") {
        const keyFile = process.env.GSC_KEY_FILE ?? "";
        const present = keyFile !== "" && fs.existsSync(keyFile);
        const oauthHint = keyFile === "" ? (0, auth_provider_js_1.cachedOAuthHint)() : "";
        checks.push({
            id: "service_key",
            ok: present,
            detail: (keyFile === "" ? "GSC_KEY_FILE is not set" : present ? `present at ${keyFile}` : `missing at ${keyFile}`) + oauthHint,
        });
    }
    else {
        try {
            const session = (0, oauth_js_1.readSession)();
            checks.push({
                id: "oauth_token", ok: Boolean(session.token),
                detail: session.token ? `cached at ${session.file}` : session.state === "mismatch" ? oauth_js_1.SESSION_MISMATCH
                    : `no cached token at ${session.file}; run setup`,
            });
        }
        catch {
            checks.push({ id: "oauth_token", ok: false, detail: "Check the OAuth client configuration and access mode." });
        }
    }
    const failed = checks.filter((c) => !c.ok).length;
    return { ok: checks.length - failed, failed, checks };
}
/** Probe local global roots only. Do not consult the registry or read client configurations. */
async function localManager() {
    const found = await (0, update_install_js_1.findGlobalInstallation)((0, client_config_js_1.packageEntrypointPath)()).catch(() => undefined);
    return found === "not-global" ? found : found?.manager;
}
async function runDoctorLocal() {
    return runDoctor(await localManager());
}
function formatVersionCheck(installed, release, globalInstall, runtime) {
    const latest = release.version;
    const cmp = (0, registry_version_js_1.compareSemver)(installed, latest);
    if (cmp === null) {
        return { id: "version", ok: true, detail: "registry latest unknown (unexpected-response); retry later" };
    }
    if (cmp === 0) {
        return { id: "version", ok: true, detail: `up to date (${installed})` };
    }
    if (cmp === 1) {
        return { id: "version", ok: true, detail: `installed ${installed} is ahead of registry latest ${latest}` };
    }
    const guidance = (0, update_compatibility_js_1.updateBlock)(release, runtime) ??
        (globalInstall ? `Compatible with this runtime. Run gsc update --to ${latest}.`
            : "Compatible with this runtime. Check the npx version, local package or plugin in the MCP client.");
    return { id: "version", ok: true, detail: `installed ${installed}, registry latest ${latest}. ${guidance}` };
}
/**
 * Non-failing registry version check: every outcome reports ok:true so it
 * never breaks a working install's diagnostics. Unknown covers offline,
 * timeout, and shape answers with a fixed reason class only.
 */
async function resolveVersionCheck(opts) {
    const result = await (0, registry_version_js_1.cachedRegistryLatest)(opts);
    if (!result.ok) {
        return { id: "version", ok: true, detail: `registry latest unknown (${result.reason}); retry later` };
    }
    return formatVersionCheck(version_js_1.CLI_VERSION, result, opts.globalInstall, opts.runtime);
}
/**
 * Map an online-check failure to a stable safe classification. Only
 * authored in-repo codes (AUTH_REQUIRED, REAUTH_REQUIRED,
 * UPSTREAM_SCHEMA_CHANGED) and fixed network/timeout sentences reach the
 * output; raw exception text (paths, tokens, upstreams) never does, while
 * each sentence keeps the actionable next step.
 */
function classifyOnlineCheckError(err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("AUTH_SESSION_MISMATCH:"))
        return oauth_js_1.SESSION_MISMATCH;
    const code = message.match(/^(AUTH_REQUIRED|REAUTH_REQUIRED|UPSTREAM_SCHEMA_CHANGED)\b/)?.[1];
    if (code === "AUTH_REQUIRED")
        return "No Google session cached (AUTH_REQUIRED). Run `gsc auth login`.";
    if (code === "REAUTH_REQUIRED")
        return "The OAuth session cannot be renewed (REAUTH_REQUIRED). Run `gsc auth login`.";
    if (code === "UPSTREAM_SCHEMA_CHANGED") {
        return "Google answered 200 with an unrecognized sites.list shape (UPSTREAM_SCHEMA_CHANGED); retry later.";
    }
    if (/timeout|timed\s*out|ETIMEDOUT|ECONNABORTED|EAI_AGAIN/i.test(message)) {
        return "Google check timed out (timeout); retry later.";
    }
    return "Google check failed (network_error); retry later.";
}
/**
 * Bounded online diagnostics: the offline checks plus exactly one `sites.list`
 * call through the shared provider (the same provider serve uses: cached
 * session refresh only, never a browser prompt). Selected properties are
 * verified by membership and reported as counts only; secret material is
 * never printed. Without `--online` the CLI never calls this.
 */
async function runDoctorOnline(deps = {}) {
    const manager = await localManager();
    const base = runDoctor(manager);
    const checks = [...base.checks];
    if (deps.toolCount !== undefined) {
        const okTools = deps.toolCount === catalog_js_1.CANONICAL_TOOLS.length;
        checks.push({
            id: "tools",
            ok: okTools,
            detail: okTools
                ? `${deps.toolCount} gsc_* tools (canonical catalog)`
                : `expected ${catalog_js_1.CANONICAL_TOOLS.length} gsc_* tools, found ${deps.toolCount}; release evidence needs reconciliation`,
        });
    }
    const provider = deps.provider ?? (0, auth_provider_js_1.getAuthProvider)();
    const fetchImpl = deps.fetchImpl ?? fetch;
    let visible = null;
    try {
        const snapshot = await (0, auth_provider_js_1.fetchSitesList)(provider, fetchImpl);
        if (snapshot.status === 401) {
            checks.push({ id: "api", ok: false, detail: "Google rejected the credentials (401). Run `gsc auth login`." });
        }
        else if (snapshot.status === 403) {
            checks.push({ id: "api", ok: false, detail: snapshot.denial ?? "Google denied access (403)." });
        }
        else if (snapshot.status < 200 || snapshot.status >= 300) {
            checks.push({ id: "api", ok: false, detail: `Google answered ${snapshot.status}; retry later.` });
        }
        else {
            visible = snapshot.entries.map((entry) => entry.siteUrl);
            checks.push({
                id: "api",
                ok: true,
                detail: `Search Console API reachable: ${snapshot.sites} propert${snapshot.sites === 1 ? "y" : "ies"} visible (one bounded sites.list call)`,
            });
        }
    }
    catch (err) {
        checks.push({ id: "api", ok: false, detail: classifyOnlineCheckError(err) });
    }
    let allowlist = [];
    let allowlistInvalid = false;
    try {
        allowlist = (0, profiles_js_1.envAllowlist)();
    }
    catch {
        allowlistInvalid = true;
    }
    if (visible === null) {
        checks.push({ id: "properties", ok: false, detail: "skipped: the API check failed, so selected properties cannot be verified" });
    }
    else if (allowlistInvalid) {
        checks.push({ id: "properties", ok: false, detail: exports.ALLOWLIST_ERROR_DETAIL });
    }
    else if (allowlist.length === 0) {
        checks.push({ id: "properties", ok: false, detail: "no allowlist configured; serve would reject every property tool call until configured" });
    }
    else if ((0, profiles_js_1.isAllowAllAllowlist)(allowlist)) {
        // Explicit allow-all covers every visible property plus future ones:
        // verification counts visible properties without enumerating the
        // allowlist (which stays exactly `all`).
        checks.push({
            id: "properties",
            ok: true,
            detail: `sites: ${exports.ALLOW_ALL_DISPLAY}: ${visible.length} propert${visible.length === 1 ? "y" : "ies"} visible to this session, future properties included`,
        });
    }
    else {
        const seen = allowlist.filter((site) => visible.includes(site)).length;
        checks.push({
            id: "properties",
            ok: seen === allowlist.length,
            detail: seen === allowlist.length
                ? `${allowlist.length} selected propert${allowlist.length === 1 ? "y" : "ies"}, all visible to this session`
                : `${seen} of ${allowlist.length} selected properties visible to this session; check sharing or the allowlist`,
        });
    }
    // Non-failing registry version check (cached for an hour): informational
    // only, every outcome reports ok:true so it never fails the run.
    checks.push(await resolveVersionCheck({
        globalInstall: manager === "npm" || manager === "bun",
        runtime: deps.runtime,
        fetchImpl: deps.versionFetchImpl ?? deps.fetchImpl ?? fetch,
        cacheDir: deps.cacheDir ?? (0, profiles_js_1.dataDir)(),
        nowMs: deps.now?.() ?? Date.now(),
    }));
    const failed = checks.filter((c) => !c.ok).length;
    return { ok: checks.length - failed, failed, checks };
}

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
exports.assertWriteEnabled = assertWriteEnabled;
exports.getAuthMode = getAuthMode;
exports.getConfig = getConfig;
exports.resolveSiteUrl = resolveSiteUrl;
exports.getSessionOAuthClient = getSessionOAuthClient;
exports.getSearchConsoleClient = getSearchConsoleClient;
const fs = __importStar(require("fs"));
const oauth_js_1 = require("./oauth.js");
const errors_js_1 = require("./gsc/errors.js");
const profiles_js_1 = require("./profiles.js");
const access_js_1 = require("./access.js");
function phrase(parts) {
    return parts.join("");
}
function readonlyCanonicalMessage(tool) {
    return phrase([
        tool,
        " is disabled in readonly mode. ",
        "Set GSC_ACCESS_MODE=full to enable ",
        "Google write operations.",
    ]);
}
function legacyScopeMessage(tool) {
    return phrase([
        tool,
        " needs full access, but this install ",
        "is in read only mode. ",
        "Set GSC_ACCESS_MODE=full to enable it ",
        "explicitly. Legacy configuration ",
        "requires GSC_SCOPES=full and ",
        "GSC_ENABLE_WRITE=1.",
    ]);
}
function legacyFlagMessage(tool) {
    return phrase([
        tool,
        " is disabled by legacy configuration. ",
        "Set GSC_ACCESS_MODE=full to enable ",
        "writes, or retain legacy ",
        "GSC_ENABLE_WRITE=1.",
    ]);
}
function writeRefusal(tool, access) {
    switch (access.source) {
        case "canonical":
            return new Error(readonlyCanonicalMessage(tool));
        case "legacy":
            if (access.scopeTier !== "full")
                return new Error(legacyScopeMessage(tool));
            return new Error(legacyFlagMessage(tool));
        default: {
            const unexpected = access.source;
            return unexpected;
        }
    }
}
function assertWriteEnabled(tool) {
    const access = (0, access_js_1.resolveAccessPolicy)();
    if (access.writesEnabled)
        return;
    throw writeRefusal(tool, access);
}
function getAuthMode() {
    const configured = process.env.GSC_AUTH_MODE;
    if (typeof configured === "string" && configured.toLowerCase() === "oauth")
        return "oauth";
    return "service_account";
}
function missingKeyMessage() {
    return phrase([
        "GSC_KEY_FILE environment variable is ",
        "required in service_account mode. ",
        "Set it to the path of your service ",
        "account JSON key file, or switch to ",
        "OAuth by setting GSC_AUTH_MODE=oauth.",
    ]);
}
function getConfig() {
    const siteUrls = (0, profiles_js_1.envAllowlist)();
    const mode = getAuthMode();
    switch (mode) {
        case "oauth":
            return { keyFile: undefined, siteUrls };
        case "service_account": {
            const keyFile = process.env.GSC_KEY_FILE;
            if (!keyFile)
                throw new Error(missingKeyMessage());
            if (!fs.existsSync(keyFile)) {
                throw new errors_js_1.GscError("AUTH_REQUIRED", "Service account key file not found. Check GSC_KEY_FILE.");
            }
            return { keyFile, siteUrls };
        }
        default: {
            const unexpected = mode;
            return unexpected;
        }
    }
}
function resolveSiteUrl(siteUrlOverride) {
    const chosen = siteUrlOverride?.trim() ?? "";
    if (chosen.length === 0) {
        throw new Error(phrase([
            "site_url is required for this tool. ",
            "Pass the exact Search Console property ",
            "(for example, https://example.com/ or ",
            "sc-domain:example.com).",
        ]));
    }
    return chosen;
}
async function getServiceAccountClient() {
    const { keyFile } = getConfig();
    const scopes = (0, oauth_js_1.scopesForTier)((0, oauth_js_1.getScopeTier)());
    const { google } = await import("googleapis");
    // Same scope set as the OAuth flow, including auth/indexing on the full
    // tier so submit tools work in service-account mode too (#2).
    const { serviceAccountClient } = await import("./auth-provider.js");
    const auth = await serviceAccountClient(keyFile, scopes);
    return google.searchconsole({ version: "v1", auth, redirect: "error", timeout: 15_000 });
}
// Tool requests must never open a browser. Resolve the active session for
// each operation and give the SDK only its short-lived access token.
async function getSessionOAuthClient() {
    const { google } = await import("googleapis");
    const { tokenForRequest, getAuthProvider } = await import("./auth-provider.js");
    const client = new google.auth.OAuth2();
    try {
        client.setCredentials({ access_token: await tokenForRequest(getAuthProvider()) });
    }
    catch (error) {
        if (error instanceof errors_js_1.GscError && error.code === "UPSTREAM_TIMEOUT")
            throw error;
        if (error instanceof Error && error.message === oauth_js_1.SESSION_MISMATCH)
            throw error;
        const expired = error instanceof Error && error.message.startsWith("REAUTH_REQUIRED");
        throw new errors_js_1.GscError(expired ? "AUTH_EXPIRED" : "AUTH_REQUIRED", (expired ? "REAUTH_REQUIRED: " : "AUTH_REQUIRED: ") + "Run `gsc auth login` in a terminal.");
    }
    return client;
}
async function getSearchConsoleClient() {
    if (getAuthMode() !== "oauth")
        return getServiceAccountClient();
    const auth = await getSessionOAuthClient();
    const { google } = await import("googleapis");
    return google.searchconsole({ version: "v1", auth, redirect: "error", timeout: 15_000 });
}

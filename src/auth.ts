import type { searchconsole_v1 } from "googleapis";
import * as fs from "fs";
import { getScopeTier, scopesForTier, SESSION_MISMATCH } from "./oauth.js";
import { GscError } from "./gsc/errors.js";
import { envAllowlist } from "./profiles.js";
import { resolveAccessPolicy, type AccessPolicy } from "./access.js";

export type AuthMode = "service_account" | "oauth";

export type SearchConsoleClient = searchconsole_v1.Searchconsole;

function phrase(parts: readonly string[]): string {
  return parts.join("");
}

function readonlyCanonicalMessage(tool: string): string {
  return phrase([
    tool,
    " is disabled in readonly mode. ",
    "Set GSC_ACCESS_MODE=full to enable ",
    "Google write operations.",
  ]);
}

function legacyScopeMessage(tool: string): string {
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

function legacyFlagMessage(tool: string): string {
  return phrase([
    tool,
    " is disabled by legacy configuration. ",
    "Set GSC_ACCESS_MODE=full to enable ",
    "writes, or retain legacy ",
    "GSC_ENABLE_WRITE=1.",
  ]);
}

function writeRefusal(tool: string, access: AccessPolicy): Error {
  switch (access.source) {
    case "canonical":
      return new Error(readonlyCanonicalMessage(tool));
    case "legacy":
      if (access.scopeTier !== "full") return new Error(legacyScopeMessage(tool));
      return new Error(legacyFlagMessage(tool));
    default: {
      const unexpected: never = access.source;
      return unexpected;
    }
  }
}

export function assertWriteEnabled(tool: string): void {
  const access = resolveAccessPolicy();
  if (access.writesEnabled) return;
  throw writeRefusal(tool, access);
}

export function getAuthMode(): AuthMode {
  const configured = process.env.GSC_AUTH_MODE;
  if (typeof configured === "string" && configured.toLowerCase() === "oauth") return "oauth";
  return "service_account";
}

function missingKeyMessage(): string {
  return phrase([
    "GSC_KEY_FILE environment variable is ",
    "required in service_account mode. ",
    "Set it to the path of your service ",
    "account JSON key file, or switch to ",
    "OAuth by setting GSC_AUTH_MODE=oauth.",
  ]);
}

export function getConfig(): { keyFile: string | undefined; siteUrls: string[] } {
  const siteUrls = envAllowlist();
  const mode = getAuthMode();
  switch (mode) {
    case "oauth":
      return { keyFile: undefined, siteUrls };
    case "service_account": {
      const keyFile = process.env.GSC_KEY_FILE;
      if (!keyFile) throw new Error(missingKeyMessage());
      if (!fs.existsSync(keyFile)) {
        throw new GscError("AUTH_REQUIRED", "Service account key file not found. Check GSC_KEY_FILE.");
      }
      return { keyFile, siteUrls };
    }
    default: {
      const unexpected: never = mode;
      return unexpected;
    }
  }
}

export function resolveSiteUrl(siteUrlOverride?: string): string {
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

async function getServiceAccountClient(): Promise<searchconsole_v1.Searchconsole> {
  const { keyFile } = getConfig();
  const scopes = scopesForTier(getScopeTier());
  const { google } = await import("googleapis");

  // Same scope set as the OAuth flow, including auth/indexing on the full
  // tier so submit tools work in service-account mode too (#2).
  const { serviceAccountClient } = await import("./auth-provider.js");
  const auth = await serviceAccountClient(keyFile!, scopes);

  return google.searchconsole({ version: "v1", auth, redirect: "error", timeout: 15_000 });
}

// Tool requests must never open a browser. Resolve the active session for
// each operation and give the SDK only its short-lived access token.
export async function getSessionOAuthClient() {
  const { google } = await import("googleapis");
  const { tokenForRequest, getAuthProvider } = await import("./auth-provider.js");
  const client = new google.auth.OAuth2();
  try {
    client.setCredentials({ access_token: await tokenForRequest(getAuthProvider()) });
  } catch (error) {
    if (error instanceof GscError && error.code === "UPSTREAM_TIMEOUT") throw error;
    if (error instanceof Error && error.message === SESSION_MISMATCH) throw error;
    const expired = error instanceof Error && error.message.startsWith("REAUTH_REQUIRED");
    throw new GscError(expired ? "AUTH_EXPIRED" : "AUTH_REQUIRED", (expired ? "REAUTH_REQUIRED: " : "AUTH_REQUIRED: ") + "Run `gsc auth login` in a terminal.");
  }
  return client;
}

export async function getSearchConsoleClient(): Promise<searchconsole_v1.Searchconsole> {
  if (getAuthMode() !== "oauth") return getServiceAccountClient();
  const auth = await getSessionOAuthClient();
  const { google } = await import("googleapis");
  return google.searchconsole({ version: "v1", auth, redirect: "error", timeout: 15_000 });
}

import { assertWriteEnabled, getAuthMode, getSessionOAuthClient } from "../auth.js";
import { serviceAccountClient } from "../auth-provider.js";
import { getInstanceAllowlist, isPageUrlAllowedByAllowlist } from "../profiles.js";
import { GscError, propertyNotAllowed } from "../gsc/errors.js";
import * as fs from "fs";

export interface IndexingClientLike {
  urlNotifications: {
    publish: (args: {
      requestBody: { url: string; type: string };
    }) => Promise<{
      data: {
        urlNotificationMetadata?: {
          latestRemove?: { notifyTime?: string | null } | null;
          latestUpdate?: { notifyTime?: string | null } | null;
        } | null;
      };
    }>;
  };
}

interface SubmitResult {
  url: string;
  type: string;
  notifyTime: string | null;
  success: boolean;
  error: string | null;
  note: string;
}

type IndexAction = "URL_UPDATED" | "URL_DELETED";

function phrase(parts: readonly string[]): string {
  return parts.join("");
}

const SUCCESS_NOTE = phrase([
  "Google has been notified. The Indexing API supports JobPosting ",
  "and BroadcastEvent embedded in VideoObject. Indexing is not guaranteed.",
]);

const FAILURE_NOTE = phrase([
  "Submission failed. Ensure the Indexing ",
  "API is enabled in your Google Cloud ",
  "project and the service account has ",
  "owner access in Search Console.",
]);

const QUOTA_LIMIT = 200;
const PACE_AFTER = 10;
const PACE_MS = 100;

function assertUrlAllowed(url: string): void {
  const allowlist = getInstanceAllowlist();
  if (allowlist === null) return;
  if (!isPageUrlAllowedByAllowlist(url, allowlist)) {
    throw propertyNotAllowed(url, allowlist.length);
  }
}

function failed(url: string, action: string, error: unknown): SubmitResult {
  const message = (error as { message?: string } | null)?.message || String(error);
  return { url, type: action, notifyTime: null, success: false, error: message, note: FAILURE_NOTE };
}

async function indexingClient(): Promise<IndexingClientLike> {
  assertWriteEnabled("URL submission");
  // Deferred on purpose: startup and metadata requests must not load the Indexing SDK.
  const { google } = await import("googleapis");
  const auth = getAuthMode() === "oauth"
    ? await getSessionOAuthClient()
    : await serviceAccountClient(indexingKeyFile(), ["https://www.googleapis.com/auth/indexing"]);
  return google.indexing({ version: "v3", auth, retry: false, redirect: "error", timeout: 15_000 }) as unknown as IndexingClientLike;
}

function indexingKeyFile(): string {
  const file = process.env.GSC_KEY_FILE;
  if (!file || !fs.existsSync(file)) {
    throw new Error("GSC_KEY_FILE is required for indexing API in service_account mode.");
  }
  return file;
}

function pace(count: number): Promise<void> {
  if (count <= PACE_AFTER) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, PACE_MS));
}

export async function submitUrl(
  url: string,
  action: IndexAction = "URL_UPDATED",
  clientOverride?: IndexingClientLike,
): Promise<SubmitResult> {
  try {
    assertWriteEnabled("URL submission");
    assertUrlAllowed(url);
  } catch (error) {
    return failed(url, action, error);
  }
  try {
    const indexing = clientOverride ?? (await indexingClient());
    const response = await indexing.urlNotifications.publish({
      requestBody: { url, type: action },
    });
    const metadata = response.data.urlNotificationMetadata;
    const update = action === "URL_DELETED" ? metadata?.latestRemove : metadata?.latestUpdate;
    const notifyTime = update?.notifyTime ?? null;
    return { url, type: action, notifyTime, success: true, error: null, note: SUCCESS_NOTE };
  } catch (error) {
    const disabled = error instanceof Error && error.message === "indexing API disabled";
    const detail = error instanceof GscError ? error.message :
      disabled ? "indexing API disabled" : "Indexing notification was not confirmed.";
    return failed(url, action, detail);
  }
}

export async function submitBatch(
  urls: string[],
  action: IndexAction = "URL_UPDATED",
  clientOverride?: IndexingClientLike,
): Promise<{
  results: SubmitResult[];
  summary: { total: number; succeeded: number; failed: number; note: string };
}> {
  if (urls.length > QUOTA_LIMIT) {
    throw new Error(phrase([
      "Google's Indexing API has a daily quota ",
      "of 200 requests. You provided ",
      String(urls.length),
      " URLs. Please reduce to 200 or fewer.",
    ]));
  }

  const results: SubmitResult[] = [];
  let client = clientOverride;
  for (const url of urls) {
    try {
      assertWriteEnabled("URL submission");
      assertUrlAllowed(url);
    } catch (error) {
      results.push(failed(url, action, error));
      continue;
    }
    try {
      if (client && results.length) await pace(urls.length);
      client ??= await indexingClient();
      results.push(await submitUrl(url, action, client));
    } catch {
      results.push(failed(url, action, "Could not authorize Indexing API access."));
    }
  }

  const succeeded = results.filter((item) => item.success).length;
  const failedCount = results.length - succeeded;
  return {
    results,
    summary: {
      total: urls.length,
      succeeded,
      failed: failedCount,
      note: phrase([
        "Daily quota is 200 URL notifications. ",
        String(succeeded),
        " submitted successfully, ",
        String(failedCount),
        " failed.",
      ]),
    },
  };
}

// Domain errors for the fetch-based GSC adapter. Every failure is a typed
// GscError: machine-readable code, retryability, and a user action.
// Provider messages are summarized, never forwarded raw (QA-sanitization).

export type GscErrorCode =
  | "AUTH_REQUIRED"
  | "AUTH_EXPIRED"
  | "AUTH_SESSION_MISMATCH"
  | "MISSING_SCOPE"
  | "API_DISABLED"
  | "PROPERTY_NOT_ALLOWED"
  | "PROPERTY_PERMISSION_DENIED"
  | "INVALID_ARGUMENT"
  | "RATE_LIMITED"
  | "QUOTA_EXCEEDED"
  | "REQUEST_BUDGET_EXCEEDED"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_ERROR"
  | "UPSTREAM_SCHEMA_CHANGED"
  | "DATASET_EXPIRED"
  | "DATASET_NOT_FOUND"
  | "INSUFFICIENT_DATA"
  | "CANCELLED";
export class GscError extends Error {
  readonly code: GscErrorCode;
  readonly retryable: boolean;
  readonly suggestedAction?: string;
  readonly retryAfterMs?: number;

  constructor(code: GscErrorCode, message: string, opts: { retryable?: boolean; suggestedAction?: string; retryAfterMs?: number } = {}) {
    super(`${code}: ${message}`);
    this.name = "GscError";
    this.code = code;
    this.retryable = opts.retryable ?? false;
    this.suggestedAction = opts.suggestedAction ?? DEFAULT_ACTION[code];
    this.retryAfterMs = opts.retryAfterMs;
  }
}

const DEFAULT_ACTION: Partial<Record<GscErrorCode, string>> = {
  CANCELLED: "do not resume automatically",
  INVALID_ARGUMENT: "correct the inputs before retrying",
  UPSTREAM_SCHEMA_CHANGED: "check the response format and client version before retrying",
  UPSTREAM_TIMEOUT: "retry later with a smaller request",
  INSUFFICIENT_DATA: "review the period, filters and available observations",
  REQUEST_BUDGET_EXCEEDED: "narrow the scope before retrying",
  UPSTREAM_ERROR: "review the request and service status before retrying",
};

// allowlist decisions surface with the same envelope as provider denials.
export function propertyNotAllowed(siteUrl: string, count: number): GscError {
  return new GscError(
    "PROPERTY_NOT_ALLOWED",
    `"${siteUrl}" is not in this instance's allowlist (${count} properties). Change the instance profile explicitly.`,
    { suggestedAction: "serve with a profile that includes the property, or add it to GSC_SITE_URLS" }
  );
}

// Inspect only the fields used for classification. Provider text stays local.
function errorSignals(detail: unknown): string {
  if (typeof detail === "string") return detail.slice(0, 500);
  if (typeof detail !== "object" || detail === null) return "";
  const nested = "error" in detail ? detail.error : detail;
  if (!nested || typeof nested !== "object") return "";
  const error = nested as Record<string, unknown>;
  const signals = [error.status, error.message, error.reason];
  for (const list of [error.errors, error.details]) {
    if (Array.isArray(list)) {
      for (const item of list.slice(0, 8)) signals.push(item?.reason);
    }
  }
  return signals.map((value) => typeof value === "string" ? value.slice(0, 500) : "").join(" ");
}

function parseRetryAfterMs(value: string | null): number | undefined {
  if (!value?.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds >= 0 && Number.isFinite(seconds * 1000) ? seconds * 1000 : undefined;
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
}

// A generic permission failure alone does not identify an OAuth scope error.
export function forbiddenError(detail: unknown, reason = "", retryAfterMs?: number): GscError {
  const signals = `${reason} ${errorSignals(detail)}`.toLowerCase();
  if (/quota|rate.?limit|resource_exhausted/.test(signals)) {
    return new GscError("QUOTA_EXCEEDED", "Google quota exceeded.", {
      retryAfterMs, retryable: true, suggestedAction: "reduce load and retry later",
    });
  }
  if (/access_token_scope_insufficient|insufficient authentication scopes/.test(signals)) {
    return new GscError("MISSING_SCOPE", "The Google session lacks a required scope.", {
      suggestedAction: "check the configured access mode and authorize the required scopes",
    });
  }
  if (/accessnotconfigured|service_disabled|api.*not enabled/.test(signals)) {
    return new GscError("API_DISABLED", "The Search Console API is unavailable for this project.", {
      suggestedAction: "check that the Search Console API is enabled for this Google Cloud project",
    });
  }
  return new GscError("PROPERTY_PERMISSION_DENIED", "Google denied access to this resource.", {
    suggestedAction: "check account and property permissions",
  });
}

// Maps an HTTP response to the error it means. Never returns: always throws.
export function throwForResponse(status: number, reason: string, detail: unknown, headers: Headers): never {
  const retryAfterMs = parseRetryAfterMs(headers.get("retry-after"));
  if (status === 400) {
    throw new GscError("INVALID_ARGUMENT", "Google rejected one or more request parameters.", { suggestedAction: "correct parameters and retry" });
  }
  if (status === 401) {
    throw new GscError("AUTH_EXPIRED", "Google rejected the credentials.", {
      suggestedAction: "run `gsc auth login` in a terminal",
    });
  }
  if (status === 403) throw forbiddenError(detail, reason, retryAfterMs);
  if (status === 404) {
    throw new GscError("PROPERTY_PERMISSION_DENIED", "The requested property or resource was not found.", {
      suggestedAction: "check the exact GSC property identifier",
    });
  }
  if (status === 429) {
    throw new GscError("RATE_LIMITED", "Google rate limited this request.", {
      retryable: true,
      retryAfterMs,
      suggestedAction: "reduce load and retry",
    });
  }
  if (status >= 500) {
    throw new GscError("UPSTREAM_ERROR", `Google answered ${status}`, {
      retryAfterMs,
      retryable: true,
      suggestedAction: "retry in a controlled way",
    });
  }
  throw new GscError("UPSTREAM_ERROR", `unexpected status ${status}`, {
    suggestedAction: "retry later",
  });
}

export function throwForTransport(err: unknown): never {
  if (err instanceof GscError) throw err;
  const name = err instanceof Error ? err.name : "";
  if (name === "AbortError") {
    throw new GscError("CANCELLED", "the request was cancelled", {
      suggestedAction: "do not resume automatically",
    });
  }
  throw new GscError("UPSTREAM_TIMEOUT", "No response from Google.", {
    retryable: true,
    suggestedAction: "retry in a controlled way",
  });
}

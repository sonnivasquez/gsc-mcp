import { isPlatformProperty } from "../setup/properties.js";
import { assertWriteEnabled, getSearchConsoleClient, resolveSiteUrl } from "../auth.js";
import { forbiddenError } from "../gsc/errors.js";
import { assertSiteAllowed, getInstanceAllowlist, isAllowAllAllowlist } from "../profiles.js";

export interface SitemapSubmitResult {
  siteUrl: string;
  sitemapUrl: string;
  success: boolean;
  error: string | null;
  note?: string;
}

type SitemapClient = Awaited<ReturnType<typeof getSearchConsoleClient>>;

function phrase(parts: readonly string[]): string {
  return parts.join("");
}

const DOMAIN_PREFIX = "sc-domain:";

function domainOf(property: string): string {
  return property.slice(DOMAIN_PREFIX.length);
}

function propertyAttempts(configured: string): string[] {
  if (!configured.startsWith(DOMAIN_PREFIX)) return [configured];
  const domain = domainOf(configured);
  const allowed = getInstanceAllowlist();
  return [configured, `https://${domain}/`, `https://www.${domain}/`].filter(
    site => allowed === null || isAllowAllAllowlist(allowed) || allowed.includes(site)
  );
}

function feedFor(property: string, explicit?: string): string {
  if (explicit) return explicit;
  if (property.startsWith(DOMAIN_PREFIX)) return `https://${domainOf(property)}/sitemap.xml`;
  return `${property.replace(/\/?$/, "/")}sitemap.xml`;
}

function propertyRejected(error: unknown): boolean {
  const response = (error as {
    response?: { status?: number; data?: { error?: { errors?: { reason?: string }[] } } };
  } | null)?.response;
  if (response?.status === 404) return true;
  if (response?.status !== 403 || forbiddenError(response.data).code !== "PROPERTY_PERMISSION_DENIED") return false;
  const reasons = response.data?.error?.errors;
  return Array.isArray(reasons) && reasons.length > 0 &&
    reasons.every((e) => e?.reason === "insufficientPermissions" || e?.reason === "forbidden");
}

function propertyNote(used: string, configured: string): string | undefined {
  if (used === configured) {
    return undefined;
  }
  return phrase([
    "The configured property (",
    configured,
    ") rejected the call, so the ",
    "URL-prefix property (",
    used,
    ") was used instead. The results belong to ",
    "that property, which may differ from the domain ",
    "property's own sitemap list.",
  ]);
}

function permissionSuffix(candidates: string[]): string {
  return phrase([
    " Tried: ",
    candidates.join(", "),
    ". Check that the authenticated account ",
    "has sitemap permission on the property in ",
    "Search Console.",
  ]);
}

function blocked(sitemapUrl: string | undefined, error: unknown): SitemapSubmitResult {
  const message = error instanceof Error ? error.message : String(error);
  return { siteUrl: "", sitemapUrl: sitemapUrl || "", success: false, error: message };
}

export async function submitSitemap(
  sitemapUrl?: string,
  siteUrlOverride?: string,
  clientOverride?: SitemapClient,
): Promise<SitemapSubmitResult> {
  try {
    assertWriteEnabled("Sitemap submission");
  } catch (error) {
    return blocked(sitemapUrl, error);
  }

  const configured = resolveSiteUrl(siteUrlOverride);
  assertSiteAllowed(configured);
  if (isPlatformProperty(configured)) {
    return blocked(sitemapUrl, "Sitemap submission requires a website property.");
  }
  const client = clientOverride ?? (await getSearchConsoleClient());
  const attempts = propertyAttempts(configured);

  for (const property of attempts) {
    const feedpath = feedFor(property, sitemapUrl);
    try {
      await client.sitemaps.submit({
        siteUrl: property,
        feedpath,
      }, { retry: false });
      const note = propertyNote(property, configured);
      return {
        siteUrl: property,
        sitemapUrl: feedpath,
        success: true,
        error: null,
        ...(note ? { note } : {}),
      };
    } catch (error) {
      if (!propertyRejected(error)) return {
        siteUrl: property, sitemapUrl: feedpath, success: false,
        error: "Sitemap submission was not confirmed. Check its status in Search Console before retrying.",
      };
    }
  }

  return {
    siteUrl: configured,
    sitemapUrl: sitemapUrl || feedFor(configured),
    success: false,
    error: "Google rejected the selected property." + permissionSuffix(attempts),
  };
}

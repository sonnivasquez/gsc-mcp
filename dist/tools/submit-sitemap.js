"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitSitemap = submitSitemap;
const properties_js_1 = require("../setup/properties.js");
const auth_js_1 = require("../auth.js");
const errors_js_1 = require("../gsc/errors.js");
const profiles_js_1 = require("../profiles.js");
function phrase(parts) {
    return parts.join("");
}
const DOMAIN_PREFIX = "sc-domain:";
function domainOf(property) {
    return property.slice(DOMAIN_PREFIX.length);
}
function propertyAttempts(configured) {
    if (!configured.startsWith(DOMAIN_PREFIX))
        return [configured];
    const domain = domainOf(configured);
    const allowed = (0, profiles_js_1.getInstanceAllowlist)();
    return [configured, `https://${domain}/`, `https://www.${domain}/`].filter(site => allowed === null || (0, profiles_js_1.isAllowAllAllowlist)(allowed) || allowed.includes(site));
}
function feedFor(property, explicit) {
    if (explicit)
        return explicit;
    if (property.startsWith(DOMAIN_PREFIX))
        return `https://${domainOf(property)}/sitemap.xml`;
    return `${property.replace(/\/?$/, "/")}sitemap.xml`;
}
function propertyRejected(error) {
    const response = error?.response;
    if (response?.status === 404)
        return true;
    if (response?.status !== 403 || (0, errors_js_1.forbiddenError)(response.data).code !== "PROPERTY_PERMISSION_DENIED")
        return false;
    const reasons = response.data?.error?.errors;
    return Array.isArray(reasons) && reasons.length > 0 &&
        reasons.every((e) => e?.reason === "insufficientPermissions" || e?.reason === "forbidden");
}
function propertyNote(used, configured) {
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
function permissionSuffix(candidates) {
    return phrase([
        " Tried: ",
        candidates.join(", "),
        ". Check that the authenticated account ",
        "has sitemap permission on the property in ",
        "Search Console.",
    ]);
}
function blocked(sitemapUrl, error) {
    const message = error instanceof Error ? error.message : String(error);
    return { siteUrl: "", sitemapUrl: sitemapUrl || "", success: false, error: message };
}
async function submitSitemap(sitemapUrl, siteUrlOverride, clientOverride) {
    try {
        (0, auth_js_1.assertWriteEnabled)("Sitemap submission");
    }
    catch (error) {
        return blocked(sitemapUrl, error);
    }
    const configured = (0, auth_js_1.resolveSiteUrl)(siteUrlOverride);
    (0, profiles_js_1.assertSiteAllowed)(configured);
    if ((0, properties_js_1.isPlatformProperty)(configured)) {
        return blocked(sitemapUrl, "Sitemap submission requires a website property.");
    }
    const client = clientOverride ?? (await (0, auth_js_1.getSearchConsoleClient)());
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
        }
        catch (error) {
            if (!propertyRejected(error))
                return {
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

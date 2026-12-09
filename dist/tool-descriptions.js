"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toolDescription = toolDescription;
function phrase(parts) {
    return parts.join("");
}
function toolDescription(name, extra = "") {
    const body = DESCRIPTIONS[name];
    if (!body) {
        throw new Error("Unknown tool description: " + name);
    }
    return body + extra;
}
const DESCRIPTIONS = {
    "gsc_page_audit": "Audit 1-5 own URLs: HTTP HTML, metadata, directives and exact-page GSC queries. Literal matches only; no JavaScript rendering or automatic edits. On demand; use nextCursor to continue explicitly.",
    "gsc_indexing_audit": "Discover own sitemap URLs and inspect Google's indexed view, up to 10 per explicit call. Indexed state is not a live test; samples do not describe whole-site indexation. Never submits URLs.",
    "gsc_internal_link_audit": "Crawl a bounded own-site HTML link graph respecting robots.txt. Prioritize observed incoming links and literal contextual suggestions. Partial graph is not proof of orphan pages. Explicit batches only.",
    "gsc_change_impact": "Record/list/delete changes or analyze before/after metrics on request. GSC_HISTORY=1 enables local history independently of exports; analyze can be transient. saveSnapshot requires a saved changeId. No scheduler, notifications or causal attribution.",
    "gsc_migration_audit": "Audit declared old/new URL mappings across authorized properties: redirects, destination HTML, indexed status and before/after metrics. Explicit batches; no edits or indexing submissions; no ranking guarantees.",
    "gsc_submit_url": "Send an Indexing API notification for an updated or deleted URL. Google supports this API for JobPosting and livestream BroadcastEvent pages; a notification does not guarantee crawling or indexing. Requires write access and appropriate credentials.",
    "gsc_submit_batch": "Send up to 200 Indexing API notifications. Google supports this API for JobPosting and livestream BroadcastEvent pages; notifications do not guarantee crawling or indexing. Requires write access and appropriate credentials; quota applies.",
    "gsc_submit_sitemap": "Submit a sitemap to Google Search Console. Submission does not guarantee crawling or indexing. Requires write access and appropriate credentials.",
    "gsc_genai_conversation_queries": phrase([
        "Classify conversational patterns in overall web query data. These are heuristics and cannot establish AI attribution. ",
        "For official AI performance use gsc_search_analytics with scope=generativeAi, which has no query dimension. ",
        "Review probe and harness matches for possible automation. Pulls abort over 50k rows per request.",
    ]),
    "gsc_image_page_audit": phrase([
        "Fetches pages from YOUR OWN site",
        " and audits every image on them ",
        "for the on-page factors that dri",
        "ve image-search performance: mis",
        "sing/empty/generic/duplicate alt",
        " text, non-descriptive filenames",
        ", missing width/height attribute",
        "s, lazy loading on the LCP candi",
        "date, srcset coverage, file form",
        "at and weight, intrinsic dimensi",
        "ons vs Google's ~250x200 indexin",
        "g minimum, ImageObject and licen",
        "sable schema, max-image-preview,",
        " inline background images, and o",
        "ptionally metadata inside image fil",
        "es (camera EXIF and GPS that sho",
        "uld be stripped, IPTC Creator/Co",
        "pyright/Caption that should surv",
        "ive, XMP DigitalSourceType on AI",
        "-generated images). Find candidate",
        " page URLs with gsc_search_analytics",
        " using searchType=image and dimensions",
        "=[page], then audit selected pages.",
        " Page URLs must ",
        "belong to the instance allowlist",
        " and every fetch stays on public",
        " hosts with redirects revalidate",
        "d; images may be fetched from pub",
        "lic CDN hosts. Returns a per-imag",
        "e findings table, page-level che",
        "cks, and an ordered top_fixes li",
        "st.",
    ]),
    "gsc_capabilities": phrase([
        "What this server can do: tools, ",
        "auth state, limits and instance ",
        "allowlist. Works offline, no cre",
        "dentials needed.",
    ]),
    "gsc_list_sites": phrase([
        "GSC properties visible to this i",
        "nstance. Preserves the exact sit",
        "eUrl identifier. Platform properties include platformProperty with platform and optional handle when supplied.",
    ]),
    "gsc_search_analytics": phrase([
        "Flexible performance query with explicit coverage. Supports generative AI performance, Google brand classification, ",
        "web multimodal results, and country/device filter lists. Sort applies ",
        "to the retrieved dataset, not to all Google data.",
    ]),
    "gsc_inspect_urls": phrase([
        "Index inspection for 1-10 URLs. ",
        "Per-URL results in input order; ",
        "one failure never discards the s",
        "uccesses.",
    ]),
    "gsc_list_sitemaps": phrase([
        "Registered sitemaps and their re",
        "ported states. Readonly; never s",
        "ubmits.",
    ]),
    "gsc_get_dataset": phrase([
        "Page through a previous result w",
        "ith zero new Google calls. Datas",
        "ets expire after 15 minutes and ",
        "never cross profiles.",
    ]),
    "gsc_performance_overview": phrase([
        "Totals, timeline and optional co",
        "mparison for a site. Totals come",
        " from the aggregate row, never f",
        "rom summing a top.",
    ]),
    "gsc_compare_periods": phrase([
        "Deterministic period comparison.",
        " Absent keys stay in their own b",
        "locks, never as zeros.",
    ]),
    "gsc_page_queries": phrase([
        "Observed queries for one exact p",
        "age URL. No title/H1/intent infe",
        "rence.",
    ]),
    "gsc_query_pages": phrase([
        "Observed pages for one exact que",
        "ry. Two URLs sharing a query is ",
        "a candidate, never proof of harm",
        ".",
    ]),
    "gsc_find_opportunities": phrase([
        "Review candidates by transparent",
        " rule: low_ctr, striking_distanc",
        "e, declining, ctr_benchmark, low",
        "_clicks. Heuristics with version",
        "ed thresholds, never diagnoses.",
    ]),
    "gsc_detect_cannibalization": phrase([
        "Queries served by several of you",
        "r own pages. Candidates for edit",
        "orial review, never consolidatio",
        "n orders.",
    ]),
    "gsc_analyze_segments": phrase([
        "Compare caller-defined segments ",
        "(brand terms, folders, countries",
        ", devices) over one retrieved da",
        "taset. Groups may overlap.",
    ]),
    "gsc_export_dataset": phrase([
        "Export a previous dataset to thi",
        "s machine (json/csv/markdown). R",
        "equires GSC_EXPORTS=1. Never ove",
        "rwrites, never uploads.",
    ]),
    "gsc_analyze_traffic_drop": phrase([
        "Traffic-drop decomposition: obse",
        "rved signals, hypotheses and mis",
        "sing evidence. Correlation is no",
        "t causation.",
    ]),
    "gsc_content_decay": phrase([
        "Three-window decline candidates ",
        "for web or image. Sustained fall",
        " only; anything less is not a fi",
        "nding.",
    ]),
    "gsc_check_alerts": phrase([
        "On-demand rule evaluation with s",
        "table alert ids. Not continuous ",
        "monitoring.",
    ]),
    "gsc_content_candidates": phrase([
        "Observed queries at weak positio",
        "ns with their observed pages. Re",
        "view, do not auto-create.",
    ]),
    "gsc_content_recommendations": phrase([
        "Prioritized action candidates wi",
        "th recoverable evidence. Nothing",
        " is edited automatically.",
    ]),
    "gsc_multi_site_overview": phrase([
        "Per-property health with isolate",
        "d failures and a shared budget. ",
        "Never sums properties.",
    ]),
    "gsc_generate_report": phrase([
        "Deterministic markdown report fr",
        "om tool outputs. No model involv",
        "ed; save is export-gated.",
    ]),
    "gsc_verify_claim": phrase([
        "Check one structured claim again",
        "st comparable evidence: verified",
        ", contradicted or unverifiable.",
    ]),
    "gsc_compare_web_image": phrase([
        "Web vs image surfaces joined by ",
        "key. Separate universes: no audi",
        "ence sums, no CTR transfer.",
    ]),
    "gsc_check_update_impact": phrase([
        "Correlate a traffic-drop window ",
        "with confirmed Google ranking up",
        "dates (core, spam, reviews) from",
        " the public Search Status Dashbo",
        "ard. Reports temporal coincidenc",
        "e only, never causation. Dashboa",
        "rd history starts Dec 2022.",
    ]),
};

---
name: google-search-console-mcp
description: "Use the local Google Search Console MCP for GSC performance, generative AI traffic, verified platform profiles, indexing and SEO audits. Check available tools and access before querying."
license: Apache-2.0
metadata:
  author: "sonnivasquez"
  version: "1.4.0"
---

## Activation Contract

Leave optional usage sharing off during assisted setup. Never grant consent, answer the usage prompt for the user or read their telemetry file. If asked, point to `gsc telemetry preview` and `gsc telemetry status`.

Use when the user asks about Search Console data: performance, queries,
pages, countries, devices, image search, index inspection, sitemaps,
content opportunities, traffic drops, verified social profiles, Google AI
performance or conversational query patterns.
Do not use for general SEO advice without data; run the tools first.

## Hard Rules

- Invoke only `gsc_*` names from `references/tool-catalog.md` (34 tools).
  Never invent tool names or strip the prefix.
- Read-only by default: 23 `read` tools never mutate Google.
- `write` (`gsc_submit_url`, `gsc_submit_batch`, `gsc_submit_sitemap`)
  requires `GSC_ACCESS_MODE=full`. Without that variable, legacy configuration
  still needs `GSC_SCOPES=full` and `GSC_ENABLE_WRITE=1`. Check `doctor`
  (`write_ops`) first; never bypass the gate or infer permission to submit.
- `fetch` covers page, indexing, internal-link and migration audits and
  `gsc_image_page_audit`: website requests are bounded and authorized;
  referenced image files can be on external public hosts.
- `local` includes `gsc_export_dataset`, `gsc_generate_report` and
  `gsc_change_impact`. Exports and saved reports need `GSC_EXPORTS=1`;
  persistent change records and snapshots need independent `GSC_HISTORY=1`.
  Transient change analysis needs neither. Never infer consent to save or delete.
- Use exact property IDs (`sc-domain:example.com` or the exact URL-prefix
  identifier returned by `gsc_list_sites`). Respect the instance allowlist.
- Evidence discipline: analyze only returned rows; absent rows are not
  zeros; cannibalization findings are candidates; update-impact overlap
  is temporal coincidence, never causal; `position` is an
  impression-weighted average, prefer deltas; `ctr` is a 0..1 fraction.

## Decision Gates

| Need | Action |
|------|--------|
| Server abilities, auth, limits | `gsc_capabilities` (offline, no credentials needed) |
| Which properties are visible | `gsc_list_sites` |
| Google AI clicks, impressions or CTR | `gsc_search_analytics` with `scope=generativeAi` after a capability check |
| Conversational phrasing | `gsc_genai_conversation_queries` on overall web queries, with AI attribution unknown |
| Totals, timeline, comparison | `gsc_performance_overview`, `gsc_compare_periods` |
| Query/page drill-down | `gsc_page_queries`, `gsc_query_pages`, `gsc_search_analytics` |
| Opportunities, decay, alerts, segments | `gsc_find_opportunities`, `gsc_content_decay`, `gsc_check_alerts`, `gsc_analyze_segments` |
| Index or sitemaps | `gsc_inspect_urls`, `gsc_list_sitemaps` |
| Large results | Page with `gsc_get_dataset` (`datasetId`, zero new Google calls) |
| Request indexing or send a sitemap | Gated `gsc_submit_url`, `gsc_submit_batch`, `gsc_submit_sitemap` with full access and explicit user authorization |
| Image page diagnosis | `gsc_image_page_audit` on allowlisted URLs |
| Live HTML and exact-page queries | `gsc_page_audit` |
| Sitemap/index sample | `gsc_indexing_audit` |
| Bounded HTML link graph | `gsc_internal_link_audit` |
| Explicit change records and comparisons | `gsc_change_impact`; persistent actions need `GSC_HISTORY=1` |
| Declared route/domain mappings | `gsc_migration_audit` |

## Execution Steps

1. Call `gsc_capabilities`, then `gsc_list_sites` to fix the exact property.
2. Query with explicit dates (`last_7_days`, `last_28_days`,
   `last_90_days`, or `startDate`/`endDate`) and dimensions
   (`date,page,query,country,device,hour,searchAppearance`).
3. For `gsc_search_analytics`, use explicit `startDate` and `endDate`;
   `hour` and `hourly_all` require each other and dates within the last ten days.
   Query `searchAppearance`
   alone, then filter a returned appearance with `equals` in a second query.
   Group by `brandedClassification` or filter with `equals` and `BRANDED` or
   `NON_BRANDED` on eligible properties. Omit `query` filters when using brand
   classification. For `webMultimodal`, omit `query` dimensions and filters.
   Group by a supported dimension such as `page`.
   For verified social profiles, preserve the exact `sc-creator-profile:` siteUrl
   from the authorized list. Never substitute a handle or platform URL.
   Limit findings to Google visibility since verification. Skip URL inspection,
   sitemaps and site crawls for platform profiles.
   For official AI performance, check `searchAnalyticsScopes` first. Use
   `scope=generativeAi` with `web`, `webMultimodal` or `discover` from 2026-05-18.
   Group by page, date, country or device (except Discover). Report clicks,
   impressions and CTR. Omit query and position. Overall already includes AI.
   Request AI totals with `dimensions: []`. Keep page breakdowns separate.
   For unfiltered click share, divide AI clicks by `gsc_performance_overview`
   `data.totals.clicks` with matching property, dates and search type.
   Skip the ratio for missing or mismatched totals or a zero denominator.
   Google combines AI Mode and AI Overviews. If the scope is unavailable,
   explain the limitation. Never infer AI traffic from query phrasing.
   Use `filterLists` for exact country or device values. Values within a list
   are ORed and conditions are ANDed. Use each dimension in only one filter form.
4. Page datasets via `gsc_get_dataset`; never re-query for pagination.
   Continue an audit explicitly with its own `nextCursor`; sessions expire
   after 15 idle minutes or server restart. Large saved history has a separate
   snapshot cursor. Reassemble each evidence format as in the catalog.
5. On `AUTH_SESSION_MISMATCH`, check the OAuth client, access mode and data
   directory of the affected instance. Recommend signing in with those settings.
   Preserve other sessions and never request tokens in chat.
6. Report status, coverage, warnings and unknowns. Completion is not proof of
   complete coverage; HTTP-only audits cannot see client-rendered content.
   No scheduler, daemon, automatic captures or causal conclusions.

## Output Contract

Return: the exact numbers observed, the property and period, coverage and
status, and what the data cannot prove. Never speculate about causes.

## References

- `references/tool-catalog.md` — full 34-tool catalog with kinds and gates.

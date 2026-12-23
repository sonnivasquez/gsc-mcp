# gsc-mcp tool catalog (34 tools, single `gsc_*` catalog)

Source of truth: `src/gsc/catalog.ts` (`CANONICAL_TOOLS`) and `src/server.ts`.
Every public name carries the `gsc_*` prefix. Never invoke a retired name
without that prefix.

## Kinds and gates

- `read` (23): read-only Google queries or local capability/dataset reads. No mutation.
- `write` (3): mutates Google. Requires `GSC_ACCESS_MODE=full`. Without the new
  variable, legacy `GSC_SCOPES=full` and `GSC_ENABLE_WRITE=1` still apply.
  Verify with `doctor` (`write_ops`); obtain user authorization before submission.
- `fetch` (5): page, indexing, internal-link, migration and image audits fetch
  authorized public pages or sitemaps; images can be on external public hosts.
- `local` (3): `gsc_export_dataset`, `gsc_generate_report`, `gsc_change_impact`.
  Export and saved reports need `GSC_EXPORTS=1`; persistent change operations
  need `GSC_HISTORY=1`. Transient change analysis does not write files. Local
  exports never overwrite or upload.

## Catalog

| Tool | Kind | Role |
|---|---|---|
| `gsc_page_audit` | fetch | Current HTTP HTML plus exact-page GSC queries; no JavaScript. |
| `gsc_indexing_audit` | fetch | Sitemap discovery and indexed-view samples, explicit batches. |
| `gsc_internal_link_audit` | fetch | Bounded link graph; observed incoming links and literal suggestions. |
| `gsc_change_impact` | local | record/list/analyze/delete; GSC_HISTORY=1 for persistence, no scheduler. |
| `gsc_migration_audit` | fetch | Explicit old/new mappings across authorized properties. |
| `gsc_capabilities` | read | Abilities, auth, limits. Offline, no credentials needed. |
| `gsc_list_sites` | read | Authorized sites and platform profiles. Use the exact siteUrl and read platformProperty when present. |
| `gsc_search_analytics` | read | Groups by `date,page,query,country,device,hour,searchAppearance,brandedClassification`. Supports `scope=generativeAi`, `searchType=webMultimodal`, `aggregationType`, and country/device `filterLists`. Returns `datasetId`. Supports `compact: true` for single-line JSON from 1.4.0. |
| `gsc_inspect_urls` | read | Index inspection, 1–10 URLs, stable order, partial results. |
| `gsc_list_sitemaps` | read | Registered sitemaps. Never submits. |
| `gsc_get_dataset` | read | Pages a previous result. Zero new Google calls. TTL 15 min, per profile. |
| `gsc_performance_overview` | read | Aggregate-row totals plus `date` timeline and optional comparison. Supports `compact: true` for single-line JSON from 1.4.0. |
| `gsc_compare_periods` | read | Full join: `compared`, `not_observed_in_current`, `not_observed_in_baseline`. |
| `gsc_page_queries` | read | Observed queries for one exact page URL. |
| `gsc_query_pages` | read | Observed pages for one exact query. |
| `gsc_find_opportunities` | read | Candidates by transparent versioned rule. |
| `gsc_detect_cannibalization` | read | Queries served by several own pages; candidates only. |
| `gsc_analyze_segments` | read | Caller-defined segment comparison over one dataset. |
| `gsc_export_dataset` | local | Local export (json/csv/markdown). Needs `GSC_EXPORTS=1`. |
| `gsc_analyze_traffic_drop` | read | Signals, hypotheses, missing evidence. Correlation is not causation. |
| `gsc_content_decay` | read | Three-window decline candidates, web or image. |
| `gsc_check_alerts` | read | On-demand rule evaluation with stable ids. |
| `gsc_content_candidates` | read | Observed queries at weak positions. |
| `gsc_content_recommendations` | read | Prioritized candidates with evidence. |
| `gsc_multi_site_overview` | read | Per-property health, isolated failures. |
| `gsc_generate_report` | local | Deterministic markdown report; save is export-gated. |
| `gsc_verify_claim` | read | `verified` / `contradicted` / `unverifiable` with tolerance. |
| `gsc_compare_web_image` | read | Web vs image join by key. |
| `gsc_submit_url` | write | Indexing API single submit. Gated. |
| `gsc_submit_batch` | write | Indexing API batch submit (max 200). Gated. |
| `gsc_submit_sitemap` | write | Sitemap submission. Gated. |
| `gsc_genai_conversation_queries` | read | Conversational patterns in overall web queries. AI attribution is unknown. |
| `gsc_image_page_audit` | fetch | On-page image audit of the user's own URLs. |
| `gsc_check_update_impact` | read | Drop window vs confirmed ranking updates; temporal coincidence only, never causal. |

## Google AI and platform reports

Use `gsc_capabilities.data.searchAnalyticsScopes` to confirm support before
sending `scope=generativeAi` to `gsc_search_analytics`. Substitute the exact
authorized property ID and requested dates in this example.

```json
{"siteUrl":"sc-domain:example.com","startDate":"2026-11-01","endDate":"2026-11-30","scope":"generativeAi","searchType":"web","dimensions":[]}
```

For an unfiltered denominator, call `gsc_performance_overview` and read
`data.totals.clicks`. Empty dimensions in `gsc_search_analytics` require the AI scope.

```json
{"siteUrl":"sc-domain:example.com","startDate":"2026-11-01","endDate":"2026-11-30","searchType":"web","includeTimeline":false}
```

- For a page breakdown use `dimensions: ["page"]`. Keep the aggregate row for
  totals. To calculate click share, divide AI clicks by overall clicks for the
  same property, dates, search type and filters only when both totals are
  available and overall clicks are positive. Missing rows leave share unknown.
- Use explicit date bounds. Skip device grouping and filters on Discover.
  AI, Discover and Google News reports omit position. Sort by clicks,
  impressions or CTR. Preserve the returned scope and coverage in the report.
- For a social profile use the exact `siteUrl` in `gsc_list_sites`, including
  `sc-creator-profile:`. The optional `platformProperty.handle` is a display
  label. Keep Google clicks separate from plays or engagement on the platform.

## Response envelope

`status`: `ok` | `partial` (batch with failures) | `error` (total
failure). Stable error codes include `AUTH_REQUIRED`, `AUTH_SESSION_MISMATCH`,
`AUTH_EXPIRED`, `PROPERTY_NOT_ALLOWED`,
`INVALID_ARGUMENT`, `DATASET_EXPIRED`/`DATASET_NOT_FOUND`, each with
`retryable` and a suggested action.

## Audit contracts

All audits run only on request. Continue the same tool with the original
parameters unchanged or property identifiers and `cursor` (`action=analyze`
for change analysis). Sessions expire after 15 idle minutes or process exit.
`complete` means scheduled work finished, not complete coverage; inspect
`status`, warnings and coverage. HTML is not JavaScript-rendered: generated
content and links remain unknown. A graph cannot prove a page is orphaned.
Results preview 20 array elements and 2000 characters per string. Retrieve
full evidence with gsc_get_dataset: group index, sort part, concatenate evidence,
then JSON.parse. Search analytics adds hour + hourly_all, and searchAppearance
alone followed by an `equals` filter. Date and hour metadata can be incomplete;
keep returned hourly offsets. Cannibalization optionally adds includeTimeline,
timelineQueryLimit and minDailyImpressions; candidates are not causal proof.
Its MCP schema does not expose filters, searchType or dataState.

A change record, list, deletion or saved snapshot requires `GSC_HISTORY=1`;
transient analysis does not. Analyze uses a stored changeId or transient change,
not both, and saveSnapshot requires the stored ID. History list with changeId
streams large snapshots as bounded base64 byte chunks
(snapshotChunk, nextCursor), independent of the transient dataset quota. Decode
blocks, group snapshotId, concatenate by offset, then decode UTF-8 and JSON.parse.
Small history remains snapshots + dataset. Partial audit errors survive continuation.
Temporal cannibalization uses evidenceBase64 parts in its dataset; reconstruct
by index and part, base64-decode and JSON.parse. meta.coverage describes previews.

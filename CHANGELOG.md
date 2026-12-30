# Changelog

## 1.4.0

**Compact analytics, simpler URL submissions and safer updates** · 2026-12-27

- Usage statistics are optional worldwide. Interactive setup asks once. Press Enter to decline. No installation ID, usage counts or country estimate before consent. Run gsc telemetry withdraw to stop sharing and request deletion in one step.
- Request compact JSON for Search Analytics and performance overviews while retaining the standard response by default.
- Submit Indexing API notifications without repeated content-type warnings. Google still decides whether to index a URL.
- The updater now checks the targeted package version against your runtime before offering or installing it.

### Compatibility

- Node 22 remains supported. Before skipping this release, check the runtime requirements of the version you plan to install.

### Documentation

- Interactive setup offers optional usage statistics once per data directory. Enter declines. Only consent permits a random installation ID, activity counts and a country estimate at first observation only. Notice 6 adds a minimal declaration with the consent language, notice version, affirmative choice and UTC day. The full receipt stays local. After 90 UTC days without a send attempt, sharing stops until you explicitly opt in again. Withdrawal removes the declaration and subtracts the directory’s contributions, including its initial country and origin, from grouped totals. Use gsc telemetry preview for details, gsc telemetry receipt to export the local choice and gsc telemetry access to review linked activity. Run gsc telemetry pause to stop offline or gsc telemetry withdraw to stop and request erasure in one step. The disable and delete commands remain available. The notice explains international processing, up to 30 days of recovery history and the separate 30-day review of closed privacy correspondence. Earlier permissions do not carry over.
- Erasure confirmation requires a separate copy of the derived replay prevention marker. This allows a restored database to honor deletion without extending the original 90-day window.

## 1.3.2

**Clearer reports when data is missing** · 2026-12-17

- Comparisons now distinguish a missing value from zero. If a period has no observations, the reported change is null.
- Reports flag partial results. If a later page request fails, recommendations keep the results already collected.
- Period comparisons now flag an unsupported scope as an error.
- Simultaneous requests share one OAuth refresh per session. A late response can no longer overwrite a newer sign-in.
- Web audits check redirect destinations, limit downloads and reuse images found more than once.

### Reporting and compatibility

- Partial recommendations include `meta.incomplete`. Reports and recommendations
  with partial failures indicate `partial`. Missing required metrics return
  `UPSTREAM_SCHEMA_CHANGED`.
- Totals report `ZERO_BASELINE` for each metric whose observed baseline is zero.
  A prior cancellation takes precedence over an expired deadline or exhausted budget.
- Update impact analysis counts declines before trimming the lists.
  Cannibalization reports retain coverage information when you include a timeline.
- Types now identify positions that can be null. Comparisons reject a `scope`
  that earlier versions could silently ignore.
- The OAuth callback works again on Node 22.0. The documentation explains
  what to do after a cancellation.
- The server retains all 34 MCP tools and three prompts. Reads avoid
  unnecessary pagination.
- This release updates dependencies and expands installation, authentication,
  transport and compatibility tests for Node and Bun.

## 1.3.1

**AI click share and local update notices** · 2026-12-10

- The setup examples show how to divide AI clicks by total clicks using the same property, dates and filters.
- Local and npx installations can report available updates without changing the version pinned in your MCP client.

### Setup and distribution

- The README and skill published on npm explain how to calculate AI click share
  from comparable totals. Packaging checks that the skill and server versions match.
- Installations in `node_modules`, including npx, can show an update notice
  during a read. Set `GSC_UPDATE_CHECK=0` to disable the check.
- The release workflow checks GitHub identity before publication and
  distinguishes npm authentication errors.

## 1.3.0

**Google AI traffic and verified profiles** · 2026-12-09

- Measure clicks, impressions and click-through rate from Google AI features across Web, multimodal search and Discover.
- Use verified creator profiles as Search Console properties. Read-only and full-access sessions stay separate for each OAuth client.
- Global npm and Bun installations can notify you when an update is available. You decide when to install it.

### Query and sign-in details

- `gsc_search_analytics` accepts `scope=generativeAi` for Web, multimodal Web
  and Discover. AI, Discover and Google News rows and exports omit average position.
- `gsc_list_sites` preserves `platformProperty` when Google returns it. Setup
  and profiles accept exact `sc-creator-profile:` identifiers.
- OAuth clients keep separate `readonly` and `full` sessions. Compatible
  existing sessions continue to work. If you see `AUTH_SESSION_MISMATCH`,
  check the client and access mode before signing in.
- Set `GSC_UPDATE_CHECK=0` to turn off automatic update checks.

## 1.2.0

**Brand filters and multimodal search** · 2026-11-20

- Compare branded and non-branded searches on eligible properties, or explore traffic from Google Lens, Circle to Search and uploaded images.
- Include multiple countries or devices in a single report and see when a row limit cuts the results short.

### New queries

The catalog retains 34 MCP tools and read-only access by default.

- `gsc_search_analytics` adds `brandedClassification` to group or filter
  branded and non-branded queries on eligible properties.
- `searchType=webMultimodal` reports performance for Google Lens, Circle to
  Search and searches with images uploaded to Google.
- `filterLists` lets you include several countries or devices in one report.
  The server validates filter combinations before querying Google.

### Coverage and diagnostics

- Coverage indicates when `maxFetchRows` drops rows from the final page
  returned by Google. `meta.googleDataAttempts` counts attempts for each
  query, including those that end in a Google error.

### Updating

Run `gsc update` once the version is available on npm. Restart your MCP
client and check `gsc --version`. The update preserves profiles, credentials
and MCP client settings.

See [Search Analytics rules and examples](docs/tools.md#novedades-de-search-analytics).

## 1.1.0

**Five new tools for audits and change analysis** · 2026-10-28

- The catalog grew from 29 to 34 tools. Audit page content, indexing, internal links and migrations, or compare performance before and after a site change.
- Save changes and snapshots locally when you opt in. Explore hourly search data, search appearance and timelines for competing URLs.

### New tools

The five new tools run on demand. Existing tool names and the default
read-only access to Google remain unchanged.

#### `gsc_page_audit` — page evidence

- Analyze one to five URLs from an authorized property.
- Combine HTML retrieved over HTTP with Search Console metrics and queries
  filtered by the exact URL.
- Check titles, descriptions, H1s, canonical URLs, robots directives and
  literal matches between queries and observed text.
- Review observations, errors and suggested improvements separately.
  Literal matches do not establish semantic equivalence. The tool leaves
  site content unchanged.

#### `gsc_indexing_audit` — URL discovery and sample inspection

- Provide explicit URLs or property sitemaps. Without either, the tool
  looks up the sitemaps registered in Search Console.
- Read XML and compressed sitemaps, including child sitemaps. Select URLs
  by sitemap order or recent `lastmod`.
- Inspect up to ten URLs per call. Individual results remain available
  if part of the sample fails.
- The report reflects Google's known index state for the sample. It does
  not run a live test, establish sitewide indexing or request indexing.

#### `gsc_internal_link_audit` — internal link graph

- Build an HTML link graph from seed URLs and the allowed inventory.
  The default limit is 100 pages and the maximum is 500.
- Review observed inbound links, depth from seeds, verified link issues
  and available Search Console metrics.
- Inspect suggestions based on literal text, headings and observed
  queries, with excerpts for checking the evidence.
- Automatic crawling respects robots.txt. A partial graph or a lack of
  observed links cannot establish that a page is orphaned.

#### `gsc_change_impact` — change comparisons and history

- Choose an explicit action from `record`, `list`, `analyze` and `delete`.
- Analyze a temporary change without writing files, or use a saved record
  and request a snapshot with `saveSnapshot`.
- Compare metrics and queries before and after the change. The defaults
  are 28 days before, seven transition days including the change date
  and 28 days after.
- Include up to three control URLs distinct from the changed URLs.
  Relative differences describe the observations without proving causality.
- The tool flags preliminary windows and leaves unavailable rows missing.
  It does not extrapolate traffic or invent results for later dates.

#### `gsc_migration_audit` — declared migrations

- Supply up to 500 explicit `oldUrl`/`newUrl` pairs, a migration date
  and authorized source and destination properties.
- Check HTTP responses, redirect chains, final destinations, canonicals,
  robots directives, index status and performance per URL.
- Review path and domain changes. When several old URLs share a
  destination, the tool counts that destination's metrics only once.
- Reports distinguish current HTTP responses from Google index evidence
  that may reflect an earlier crawl.
- The tool leaves redirects unchanged, submits no URLs to Google and
  cannot certify traffic recovery or overall migration success.

### Search Analytics and cannibalization

- Use the `hour` dimension in `gsc_search_analytics` together with
  `dataState=hourly_all`. Each requires the other. Google limits hourly
  data to the last ten days.
- Responses preserve hourly offsets, `metadata.first_incomplete_date` and
  `metadata.first_incomplete_hour` when available to identify provisional data.
- Query `searchAppearance` as the sole dimension first. Then use a returned
  value as an `equals` filter in another query.
- The public parameter remains `searchType`. Both adapters and the
  sample setup query send the `type` field to Google.
- The server exposes `aggregationType` and validates incompatible
  combinations before querying Google. `byProperty` excludes grouping or
  filtering by page, Discover and Google News. `byNewsShowcasePanel`
  requires the corresponding search type and `NEWS_SHOWCASE` filter,
  without page grouping or filtering.
- The News tab in Search (`news`) supports queries. The Google News
  report (`googleNews`) does not. Discover rejects `query` and `device`
  as dimensions or filters.
- `upstreamAggregationType` preserves Google's reported aggregation
  separately from the existing compatibility field.
- `gsc_detect_cannibalization` adds optional `includeTimeline`,
  `timelineQueryLimit` and `minDailyImpressions`. The timeline analyzes
  up to ten selected queries, with five by default.
- A timeline summary requires seven observed days. A sustained change
  requires three consecutive calendar days. Ties remain indeterminate.
  Missing days count neither as zeroes nor as part of a streak.
- Results remain candidates for review. Shared daily traffic across URLs
  does not establish simultaneous visibility in search results or SEO harm.

### Local history, cursors and evidence

- `GSC_HISTORY=1` enables persistent records, reads, deletion and snapshots.
  It operates independently of `GSC_EXPORTS=1` and adds no Google permissions.
  Temporary analysis requires neither flag.
- History is isolated by profile and property, with atomic writes,
  idempotency keys and a cumulative limit of 100 MiB. There is no automatic purge.
- Audits use capacity-limited sessions in memory. Pass `nextCursor` back
  as `cursor` to continue. Sessions expire after fifteen minutes of
  inactivity or a process restart.
- Previews identify truncated results. `gsc_get_dataset` retrieves the
  collected evidence without repeating Google queries. Datasets expire
  fifteen minutes after creation and may be evicted sooner for capacity.
  They provide neither a permanent archive nor exhaustive coverage.
- Audit fragments use `index`, `part`, `parts` and `evidence`. Timeline
  evidence uses `evidenceBase64`. The documentation explains how to
  reconstruct each format, including the audit summary.
- Large snapshots use base64-encoded `snapshotChunk` blocks of up to
  24 KiB and a separate persistent cursor. Concatenate the decoded bytes
  by snapshot and offset before reading UTF-8 and parsing JSON.
- Deletion affects local history only. Cancellation after file removal
  begins can leave a partial deletion. Signing out does not automatically
  erase records or snapshots.
- `complete` means the bounded task finished. Check `status`, warnings,
  individual failures and reasons for incomplete coverage to assess the result.

### Limits and fixes

- Each audit call has up to 60 seconds and twelve attempts against Google.
  Web reads enforce per-resource timeouts, size limits and redirect checks.
  HTML has a 2 MiB limit.
- Discovery processes up to ten sitemap files per call, with a 50 MiB
  uncompressed budget and up to 10,000 discovered URLs.
- At the discovery limit, the tool reports limited coverage and stops
  issuing cursors that cannot make progress.
- A sitemap that exceeds the remaining byte budget can resume on the next
  call. Resources above the total limit receive an explicit rejection.
  An out-of-scope child leaves valid siblings available.
- Redirects count toward the final HTTP URL. The tool deduplicates aliases,
  inbound links and suggested sources and avoids suggesting self-links.
- Robots directives are parsed by token and crawler scope. For example,
  `max-image-preview:none` does not imply `noindex`. The tool also evaluates
  headers on non-HTML responses.
- Failures in earlier batches retain their partial status across continuations.
  A budget pause alone leaves no permanent failure.
- Cancellation stops pending work and is checked before history changes.
  The overall deadline also bounds unresponsive DNS and OAuth providers.
- Timeline previews have a size limit and retain retrievable evidence.
  Dataset capacity is measured in UTF-8 bytes.

### Documentation, distribution and compatibility

- The catalog, MCP schemas, capabilities, registry metadata and installation
  checks cover all 34 tools. The historical 29-tool fixture remains alongside
  an independent snapshot of the current contract.
- The release corrects references to retired image tools and capability
  indicators for image analysis and GenAI queries.
- The bundled skill moves to 1.1.0. The README, full catalog, English and
  Spanish guides and privacy documentation cover examples, permissions,
  cursors and limits.
- The website adds tool, audit, history and Analytics references with
  navigation, canonical metadata and a 13-URL sitemap. Tests compare the
  examples with MCP SDK schemas.
- The CLI, package, distribution manifest, MCP registry and website
  all report 1.1.0.
- The server retains Node.js 22 or later and Bun support. The three tools
  that write to Google still require explicit activation. Export and
  history storage each require separate consent.
- Verification covers Node, Bun, the Spanish locale, Windows with Node 22
  and 26, and installed tarball tests on Linux and Windows.
- The Search Analytics, OAuth, indexing, sitemap, image and GenAI query
  modules retain their names and required inputs.
- The Node 22 Docker image can start the stdio server and list tools
  without credentials. Its build context excludes secrets and local state.
- CI distinguishes MCP, web and shared changes. Both groups depend on
  the canonical catalog. Unknown paths or incomplete diffs run both groups.
- Sitemap `lastmod` uses Git dates for the files behind each page,
  with full history in CI and explicit dependencies for the catalog
  and shared examples.
- Release preflight requires successful Node, Bun and both Windows matrix
  jobs for the exact commit and attempt. The package goes through an audit
  and installation tests before publication. Finalization compares the npm
  bytes with the candidate and verifies the GitHub tag and assets.

### Updating and scope

```sh
npm install -g @sonnivasquez/gsc-mcp@1.1.0
```

Alternatively, use `gsc update`. Check `gsc --version` and restart the MCP
client to stop running the previous server. The update preserves tokens,
profiles and client settings.

Audits run only on request. The package installs no scheduler, daemon,
continuous monitoring or notification service. `gsc_check_alerts` still
runs on demand. Analysis uses the HTML received over HTTP. Content and links
generated by JavaScript remain unknown. Indexing and rankings are never guaranteed.

## 1.0.0

**First stable release** · 2026-10-11

- The 29 existing tools moved to the stable release with read-only access by default. Existing users could upgrade without migrating their configuration.

### Compatibility and setup

This release preserves the catalog and behavior of 0.1.0 without adding
operations against Google.

- The `gsc` CLI and `gsc-mcp` alias support Node.js 22 or later and Bun.
- The 29 MCP tools include 24 canonical `gsc_*` tools and five legacy tools.
- Writes require explicit activation and credentials with the relevant permissions.
- Quick Connect uses shared read-only OAuth. Users can also manage their
  own OAuth clients or service accounts.
- Setup includes MCP client configuration, `doctor` diagnostics and
  explicit selection of authorized properties.
- Distribution documentation removes operational evidence, property
  identifiers and real account metrics from the changelog.
- The CLI, MCP metadata and setup messages use the same version.
- `gsc update` reinstalls the latest published version using npm or Bun
  according to the runtime and verifies the version on disk. `gsc update --check`
  only compares versions. `doctor --online` adds a non-blocking version
  check that reports newer releases without failing the command.

### Updating

```sh
npm install -g @sonnivasquez/gsc-mcp@1.0.0
```

Use `gsc update` for an assisted upgrade to the latest release or
`gsc update --check` to compare versions without installing.

Existing access restrictions and Google permissions remain in place.
Upgrading leaves earlier published packages and downloaded copies unchanged.

## 0.1.0

**First npm release** · 2026-10-11

- Install GSC MCP from npm, connect a Google account with OAuth and check your setup from the command line.

### Initial distribution

The first npm package includes global installation, OAuth authentication,
diagnostics and an MCP tool catalog. This entry omits internal validation logs.

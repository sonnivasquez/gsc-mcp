# Google Search Console MCP server

[![npm version](https://img.shields.io/npm/v/@sonnivasquez/gsc-mcp)](https://www.npmjs.com/package/@sonnivasquez/gsc-mcp)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/sonnivasquez/gsc-mcp)](https://github.com/sonnivasquez/gsc-mcp)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-listed-blue)](https://registry.modelcontextprotocol.io/)
[![Listed on MCP Collection](https://mcpcollection.com/badge/google-search-console-mcp.svg)](https://mcpcollection.com/server/google-search-console-mcp)
[![Glama score](https://glama.ai/mcp/servers/sonnivasquez/gsc-mcp/badges/score.svg)](https://glama.ai/mcp/servers/sonnivasquez/gsc-mcp)

<!-- TODO: add screenshots/demo.gif and switch the preview below to that file. The PNG stays until the GIF exists. -->

![Google Search Console MCP server](<screenshots/google search console MCP.png>)

A local Google Search Console MCP server to compare search performance, find SEO opportunities, and check URL indexing status from your AI assistant using your own Google Search Console data.

GSC MCP is an open-source MCP server by [Sonni Vasquez](https://github.com/sonnivasquez). It runs locally over stdio with Node.js or Bun and provides 34 tools. Google API requests run from your machine, with read-only Google access by default and access limited to the properties you select.

[Website](https://gscmcp.dev/) · [npm package](https://www.npmjs.com/package/@sonnivasquez/gsc-mcp) · [Quickstart](docs/quickstart.md) · [Guía en español](docs/quickstart.es.md) · [Tool catalog](docs/tools.md)

This is an independent project, not an official Google product.

## Install with npx

**Usage statistics are optional and off by default worldwide.** Interactive setup asks once per data directory. Press Enter to decline. Only explicit consent creates an ID and allows usage counts and a country estimate. See the [notice and example payload](https://gscmcp.dev/telemetry#schema) and [privacy policy](PRIVACY.md).

The buttons and snippets below start the local stdio server with `npx -y @sonnivasquez/gsc-mcp`. They set `GSC_AUTH_MODE=oauth` and `GSC_ACCESS_MODE=readonly`. They do not sign you in to Google and they do not choose a property. Node.js 22 or newer is required. After the client starts the server, set `GSC_SITE_URLS` to your Search Console property and run `gsc auth login` or `gsc setup`. Quick Connect uses the shared read-only OAuth client shipped in this package, so you do not create a Google Cloud project for that path.

[![Install in Cursor](https://img.shields.io/badge/Install%20in-Cursor-000000)](https://cursor.com/en/install-mcp?name=gsc-mcp&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzb25uaXZhc3F1ZXovZ3NjLW1jcCJdLCJlbnYiOnsiR1NDX0FVVEhfTU9ERSI6Im9hdXRoIiwiR1NDX0FDQ0VTU19NT0RFIjoicmVhZG9ubHkifX0%3D)
[![Install in VS Code](https://img.shields.io/badge/Install%20in-VS%20Code-0098FF)](https://insiders.vscode.dev/redirect/mcp/install?name=gsc-mcp&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40sonnivasquez%2Fgsc-mcp%22%5D%2C%22env%22%3A%7B%22GSC_AUTH_MODE%22%3A%22oauth%22%2C%22GSC_ACCESS_MODE%22%3A%22readonly%22%7D%7D)

### Claude Code

Replace `sc-domain:example.com` with your Search Console property id:

```bash
claude mcp add gsc-mcp -e GSC_AUTH_MODE=oauth -e GSC_ACCESS_MODE=readonly -e GSC_SITE_URLS=sc-domain:example.com -- npx -y @sonnivasquez/gsc-mcp
```

### JSON config

Same command, for a client that reads `mcpServers`. Replace the example property:

```json
{
  "mcpServers": {
    "gsc-mcp": {
      "command": "npx",
      "args": ["-y", "@sonnivasquez/gsc-mcp"],
      "env": {
        "GSC_AUTH_MODE": "oauth",
        "GSC_ACCESS_MODE": "readonly",
        "GSC_SITE_URLS": "sc-domain:example.com"
      }
    }
  }
}
```

## Why this one

Quick Connect is the path that skips creating a Google Cloud OAuth client. Custom OAuth and service accounts in this same server still use credentials you create. Both paths run locally.

| | Quick Connect in this server | Your own Google credentials |
|---|---|---|
| Google Cloud project | Not required. This package ships a shared read-only OAuth client. | Custom OAuth needs your client (`GSC_OAUTH_SECRETS_FILE`, or `GSC_OAUTH_CLIENT_ID` plus `GSC_OAUTH_CLIENT_SECRET`). A service account needs `GSC_KEY_FILE`. |
| Where it runs | Local stdio process. Google API requests run from your machine. | Same local process. |
| Default access | Read-only. Setup refuses full access for Quick Connect. | Read-only unless `GSC_ACCESS_MODE=full`. That mode enables `gsc_submit_url`, `gsc_submit_batch`, and `gsc_submit_sitemap`. |
| Tools | 34 `gsc_*` tools registered by the server. | The same 34 tools. |
| Also registered here | `gsc_genai_conversation_queries`, `gsc_check_update_impact`, and `gsc_image_page_audit`. | The same tools. |

`gsc_genai_conversation_queries` classifies conversational patterns in regular web queries. It cannot attribute a query to AI. `gsc_check_update_impact` compares a drop window with confirmed ranking updates and reports temporal coincidence only. `gsc_image_page_audit` fetches your own pages and their image bytes.

## What you can do

| SEO task | What GSC MCP returns | Example tools |
|---|---|---|
| Understand a traffic change | Clicks, impressions, CTR, average position and period comparisons by page or query | `gsc_performance_overview`, `gsc_compare_periods`, `gsc_analyze_traffic_drop` |
| Prioritize pages and queries | Candidates with low CTR, weak positions or declining traffic, using explicit thresholds | `gsc_find_opportunities`, `gsc_content_decay` |
| Review competing pages | Queries served by multiple pages on your site, with evidence for editorial review | `gsc_detect_cannibalization`, `gsc_query_pages` |
| Inspect indexing and sitemaps | Google's indexed view of selected URLs and registered sitemap states | `gsc_inspect_urls`, `gsc_list_sitemaps` |
| Compare segments | Brand terms, site folders, countries, devices, or web versus image search | `gsc_analyze_segments`, `gsc_compare_web_image` |
| Audit on-page images | Findings from downloading your own pages and their referenced images | `gsc_image_page_audit` |
| Audit a page or an index sample | Current HTTP HTML and exact-page queries, or indexed-view inspection from sitemap discovery | `gsc_page_audit`, `gsc_indexing_audit` |
| Review internal links | Bounded HTML link graph and literal suggestions | `gsc_internal_link_audit` |
| Evaluate changes or a migration | Observed before/after metrics and declared URL mappings | `gsc_change_impact`, `gsc_migration_audit` |
| Prepare reports | Markdown reports and optional local dataset exports | `gsc_generate_report`, `gsc_export_dataset` |

These are analysis tools. Opportunity and cannibalization results are candidates to review, not proof that a particular SEO change will improve rankings.

### Compact responses

Starting in 1.4.0, add `"compact": true` to `gsc_search_analytics` or `gsc_performance_overview` for single-line JSON. This removes formatting whitespace and preserves the same fields, rows, warnings and limits. Omit the flag for indented JSON. For additional Search Analytics rows, pass `meta.datasetId` to `gsc_get_dataset` in the same session and profile. [Examples](docs/tools.md#respuestas-compactas).

### Google AI traffic and platform profiles in 1.3.0

> How many clicks came from Google’s AI features in November? Show the total first, then the top ten pages by clicks.

Check that `gsc_capabilities` lists `generativeAi` in `searchAnalyticsScopes`. For the total, pass this input to `gsc_search_analytics` with your exact property ID and dates.

```json
{
  "siteUrl": "https://example.com/",
  "startDate": "2026-11-01",
  "endDate": "2026-11-30",
  "searchType": "web",
  "scope": "generativeAi",
  "dimensions": []
}
```

For the page breakdown, change `dimensions` to `["page"]` and add `"resultLimit": 10`. Keep the total from the first request. The default `overall` scope already includes AI traffic, so adding the two scopes would double-count it.

For the share of AI clicks in unfiltered web traffic, call `gsc_performance_overview` with the same `siteUrl`, dates and `searchType` and set `includeTimeline` to `false`. Divide `data.rows[0].clicks` from the AI total by `data.totals.clicks` from the overview. Leave the share unknown if the totals are missing, the denominator is zero or the filters differ. Empty `dimensions` in `gsc_search_analytics` require `scope=generativeAi`.

Google reports clicks, impressions and CTR from May 18, 2026 for `web`, `webMultimodal` and `discover`. You can group by page, country, date or device, except that Discover excludes device. Google combines AI Overviews and AI Mode and omits individual queries and average position.

**Verified social profiles.** Copy the exact `sc-creator-profile:` identifier from `gsc_list_sites` into `siteUrl`. The optional `platformProperty` gives the platform and, when available, the handle. Reports cover visibility on Google from the verification date. Keep native YouTube, Instagram, TikTok and X engagement metrics separate. [Examples and limits](docs/tools.md#ia-generativa-y-perfiles-de-plataformas).

### Other Search Analytics reports

These options are available in `gsc_search_analytics` from version 1.2.0 onward.

- **Branded and non-branded traffic.** Group or filter using Google's `brandedClassification` on eligible properties.
- **Web multimodal performance.** Use `searchType: "webMultimodal"` to see which pages earn clicks and impressions from Google Lens, Circle to Search, and image uploads in Google Search.
- **Multiple countries or devices.** Use `filterLists` to bring several markets or device types into one report.

[Search Analytics examples](https://gscmcp.dev/docs/analytics) · [Input rules and coverage](docs/tools.md#novedades-de-search-analytics) · [Changelog](CHANGELOG.md)

## Get started

You need **Node.js 22 or newer**, npm or Bun, and a Google account with access to a Search Console property. Bun can install the package and run the MCP server; the global `gsc` CLI still requires Node.js.

```bash
npm install -g @sonnivasquez/gsc-mcp
gsc setup
```

Setup guides you through:

1. **Sign in to Google.** Choose read-only Quick Connect, or use your own OAuth client or a service account.
2. **Choose properties.** Select the Search Console properties this server may access.
3. **Connect your client.** Review and approve the configuration preview. Setup preserves other MCP servers.

Quick Connect uses a shared Desktop OAuth application and needs no Google Cloud project setup. Complete Google sign-in in your browser. Never paste passwords, OAuth credentials or tokens into an AI chat.

Check your local installation and saved authentication state:

```bash
gsc doctor
gsc auth status
```

To check access with a minimal request to Google, run `gsc auth status --online`. Restart your MCP client if the tools do not appear.

### Other installation options

With Bun as the package manager:

```bash
bun install -g @sonnivasquez/gsc-mcp
gsc setup
```

The shell installer installs the latest package globally and opens setup. It uses npm by default and does not use `sudo`:

```bash
curl -fsSL https://gscmcp.dev/install.sh | sh
```

To use Bun with the installer:

```bash
curl -fsSL https://gscmcp.dev/install.sh | sh -s -- --manager bun
```

[Read the installer](https://gscmcp.dev/install.sh) or follow the [quickstart](docs/quickstart.md) for details.

### Supported clients

Guided setup supports Claude Desktop, Claude Code, Cursor, Codex, OpenCode and Pi. It can also print JSON for another compatible MCP client. GSC MCP uses **local stdio**, so the client must support launching a local server.

See [client setup instructions](https://gscmcp.dev/docs/clients). Use `gsc setup --dry-run` to preview changes or `gsc setup --verbose` for configuration details. OpenCode and Pi configuration is global.

### Install with your AI agent

Copy this prompt into an agent that can run terminal commands. You complete Google sign-in yourself:

```text
Install @sonnivasquez/gsc-mcp globally with npm, or Bun if I prefer, then run gsc setup.
Use read-only Quick Connect. Help me sign in to Google, choose my Search Console
properties and connect my MCP client while preserving other MCP servers.
Never ask me to paste credentials or tokens into chat. Verify with gsc doctor
and tell me whether I need to restart my client. Do not query Search Console
until I ask.
```

## Try it with your site

After setup, ask your assistant to list the properties it can access. Use an exact property identifier such as `sc-domain:example.com` or `https://example.com/` in subsequent requests.

The prompts below are examples, not measured results:

```text
For sc-domain:example.com, compare the last 28 days with the previous period.
Show the pages with the largest observed click losses, including impressions,
CTR and average position. State the dates and coverage of the returned data.
```

```text
Find queries for sc-domain:example.com with at least 500 impressions and CTR
below 2% in the last 28 days. Show their ranking pages and prioritize candidates
for a title and snippet review. Do not edit the site.
```

```text
Inspect these three URLs on my selected property and show Google's indexed
status for each. Then list its registered sitemaps. Do not submit anything.
```

You can also ask for pages with sustained traffic declines, query overlap across your own pages, brand versus non-brand segments, or a Markdown performance report. Saving reports and exporting datasets require `GSC_EXPORTS=1` in your MCP client's server environment. Restart the client after changing that environment.

## On-demand website audits and change history

Version 1.1.0 adds `gsc_page_audit`, `gsc_indexing_audit`,
`gsc_internal_link_audit`, `gsc_change_impact`, and `gsc_migration_audit`.
They combine bounded HTTP HTML or sitemap reads with your own GSC data.
They do not render JavaScript or run in the background; client-rendered content
and links remain unknown. Continue batches
explicitly using `nextCursor`; sessions expire after 15 idle minutes.

`GSC_HISTORY=1` enables explicit local change records and saved measurements,
independently of `GSC_EXPORTS`. Transient before/after analysis needs no history.
Results may be partial even when the scheduled work completes: check status,
coverage and warnings. Full evidence may require `gsc_get_dataset`. No alerts
service, scheduler or automatic captures are installed.
See [audit inputs, limits, evidence pagination and examples](docs/tools.md#auditorías-bajo-demanda-110).
These audits require version 1.1.0 or later. Check `gsc_capabilities` in the
running server after updating and restarting your MCP client.

## Authentication and access

| Connection | Requirements | Access |
|---|---|---|
| Quick Connect | Browser sign-in with a Google account that can access the property | Read-only, using the shared OAuth application |
| Custom OAuth | Your own Google Cloud OAuth client and browser sign-in | Read-only, or full access after explicit configuration |
| Service account | Your own credentials file and permissions for the property | Read-only, or full access after explicit configuration |

Read-only access blocks Google write operations. Full access uses `GSC_ACCESS_MODE=full` and enables sitemap submission and eligible Indexing API URL notifications. Setup asks for separate confirmation before enabling writes. Quick Connect does not support full access.

URL Inspection reads Google's indexed view; it does not request indexing. Indexing API submissions have eligibility and permission requirements and do not guarantee indexing. See the [credentials guide](https://gscmcp.dev/docs/credentials) and [tool catalog](docs/tools.md) before enabling writes.

Choosing all properties also includes future properties and requires an explicit confirmation. Setup's `--yes` option does not enable writes, a sample query, or the optional agent skill.

## Privacy and data limits

GSC MCP runs locally. OAuth tokens stay in your local data directory, `~/.gsc-mcp/` by default, or `GSC_DATA_DIR`. Quick Connect shares an OAuth application and its Google API quotas. The maintainer receives neither your tokens nor access to your properties.

After you agree, a new MCP connection can send a random installation ID and usage counts to `telemetry.gscmcp.dev`. Cloudflare processes the connection across borders. The receiver uses an IP-based country estimate only on first observation. Our EU database keeps activity and totals for up to 90 days. To undo your contribution, a derived key links your first observation to its country and origin until that mark is removed. The public client includes an explicit opt-in, notice version, language and UTC day of acceptance until confirmed. It can repeat a missing declaration only within the first 90 UTC days. We store this declaration and its UTC receipt day while linked activity exists. The exact time stays local. After deletion or expiry, earlier states may remain recoverable for up to 30 additional days through [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). Sites, queries, prompts, credentials and Search Console results are excluded. Clients sharing `GSC_DATA_DIR` share the decision and ID. These counts represent participating directories, not individual people.

- `gsc telemetry status` reports the current choice, any environment block and pending erasure. `gsc telemetry preview` explains the policy offline with a fictional example.
- `gsc telemetry enable` opens the interactive choice. Accept only in a private directory and reconnect the MCP. `gsc telemetry pause` (also `disable`) stops sharing offline without requesting erasure. Sharing again requires a fresh choice and generates a new ID.
- After 90 UTC days without an attempt to send counts, sharing turns off. An older choice only works while the receiver still has linked activity. Restoring an old directory cannot restart counting after confirmed erasure. To start again, run `gsc telemetry enable` and opt in. There is no automatic prompt.
- `gsc telemetry receipt` prints the last local acceptance as JSON with scope, notice version, language and acceptance and end times. It includes no keys or ID. It lasts through consent and up to 90 days after sharing stops, unless replaced by a new acceptance or reset. Expired items are cleaned up on next use. This editable receipt cannot establish remote deletion.
- `gsc telemetry access` retrieves unexpired activity, the declaration and any initial country and origin for this directory. Read keys are available from notice 4 onward. Type `access` in a private terminal to send separate read keys. Reading also works during a pause or pending erasure for up to 90 days from the last attempted send.
- `gsc telemetry withdraw` (also `delete`) stops sharing and sends the available private deletion keys to request erasure of linked activity. A replay prevention marker lasts up to 90 days. A separate D1 database keeps the same derived marker and expiry so a restore can respect erasure. Confirmation waits for both copies. Withdrawal also removes the declaration and first-observation details and subtracts this directory’s counts from all totals. If pending, keep the directory and retry manually before the keys expire. Environment blocks also prevent access and deletion requests.
- `gsc telemetry reset` discards local keys and the receipt after confirmation. It leaves sharing off and cannot erase remote records. Request erasure first.

Sonni Vasquez in Peru is responsible for these statistics. Send privacy requests to [privacy@gscmcp.dev](mailto:privacy@gscmcp.dev). Never email tokens, IDs, preference files or keys. Cloudflare forwards incoming requests to the operator’s personal Gmail inbox. Both providers may process mail abroad. The operator manually reviews and deletes correspondence 30 days after closing each case, keeping only what a documented legal obligation or pending claim requires.

Set `GSC_TELEMETRY=0`, `GSC_TELEMETRY_DISABLED=1`, `DO_NOT_TRACK=1` or `OTEL_SDK_DISABLED=true` to block sharing in a process. CI also blocks it. Environment variables, Google login, updates and `--yes` cannot grant consent.

Each OAuth client ID and access mode (`readonly` or `full`) has its own session in that directory. GSC MCP can reuse an older `oauth-token.json` when its client and permissions match. If you see `AUTH_SESSION_MISMATCH`, check the OAuth client and `GSC_ACCESS_MODE`, then run `gsc auth login` with those same settings. Use a separate `GSC_DATA_DIR` for each Google account if they share a client ID and mode.

If you already use `full` and connect a second client in `readonly`, sign in once with the read-only configuration. Leave the full-access session in place. [Check which session the CLI is using](https://gscmcp.dev/docs/troubleshooting#session-mismatch).

Website audits fetch selected pages, robots.txt and sitemaps directly from authorized properties. The image audit also fetches referenced images, including images served by external public hosts.

Tool responses go to your MCP client and may be sent to its AI provider. Local execution does not mean your Search Console data stays entirely on your machine. Review your client's retention and training settings and the [privacy policy](PRIVACY.md).

When interpreting results:

- Date presets such as `last_28_days` end three days before today in Pacific Time. This is a conservative product default, not a guarantee of Google's data availability.
- Search Console returns limited rows and coverage. Missing rows are not necessarily zero traffic.
- Average position is an impression-weighted average, not a live rank tracker.
- Traffic drops and overlap with Google updates do not establish causation.
- URL Inspection does not trigger a live crawl or guarantee indexing.
- Alerts run on demand; GSC MCP does not continuously monitor your site.

## Update or uninstall

Updating preserves the preference in the same data directory while the notice stays the same. Earlier permissions do not transfer to notice 6. If collection becomes available after consent, the same ID would help recognize upgrades including the move to 2.0. A first observation can come from an existing installation. Before removing local files, run `gsc telemetry delete` and keep the directory if deletion is pending. The npm update check is separate (`GSC_UPDATE_CHECK=0`).

On a global npm or Bun installation, `gsc setup` and `gsc auth login` can offer
updates in an interactive terminal. GSC MCP also checks during read requests.
Clients that support confirmation can ask before the request runs. Other
clients receive the notice with the result. To update from a chat notice,
run the suggested `gsc update --to <version>` command and reconnect the MCP server.
Local packages and npx installs can show a notice alongside a read result.
Update the version pinned by the plugin or npx command, or install the new
package at the configured local path. Reconnect and check `gsc_capabilities`
for the running version. A global reinstall leaves those clients unchanged.
Set `GSC_UPDATE_CHECK=0` to turn off automatic checks.

Check for a newer release without installing it:

```bash
gsc update --check
```

From 1.4.0, `gsc update` and `gsc update --to <version>` check the selected release against the Node or Bun process running the CLI. If the minimum is unknown or unmet, the installed copy stays in place. Run `gsc doctor` offline to see the runtime, installation manager and command that setup would write. Match the executable against your MCP client configuration. Bun can install a package that runs under Node.

**Upgrading from before 1.4.0 or skipping it?** Older updaters lack this check. Before using an unpinned command, compare `npm view @sonnivasquez/gsc-mcp@latest engines` with `node --version` or `bun --version` for the client's executable. Upgrade that runtime first or pin an exact compatible 1.x release. For example, to keep 1.3.2 on Node 22, use `npm install -g @sonnivasquez/gsc-mcp@1.3.2` or pin `@sonnivasquez/gsc-mcp@1.3.2` in the npx arguments. Check `gsc --version`, reconnect and confirm the server version with `gsc_capabilities`.

Uninstall with `npm uninstall -g @sonnivasquez/gsc-mcp` or `bun remove -g @sonnivasquez/gsc-mcp`. Removing the package does not revoke Google access or delete saved tokens. Follow the [uninstall guide](https://gscmcp.dev/docs/uninstall) to remove local data or revoke access.

## Documentation

- [Quickstart](docs/quickstart.md) · [Guía rápida en español](docs/quickstart.es.md)
- [Tool catalog and response contracts](docs/tools.md)
- [Credentials and permissions](https://gscmcp.dev/docs/credentials)
- [Supported clients](https://gscmcp.dev/docs/clients)
- [CLI commands](https://gscmcp.dev/docs/commands)
- [Troubleshooting](https://gscmcp.dev/docs/troubleshooting)
- [Privacy](PRIVACY.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md)

## Development

```bash
npm ci
npm run typecheck:node
npm run test:node
```

For Bun, build with `bun run build` and run `bun --test test`. The package includes an optional [Google Search Console MCP agent skill](skills/google-search-console-mcp/SKILL.md), available from setup with `--install-skill`.

## License and attribution

Apache-2.0. Copyright Sonni Vasquez.

If this server helps, star the repo: https://github.com/sonnivasquez/gsc-mcp

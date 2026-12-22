# GSC MCP telemetry · opt-in client and synthetic pilot

The Worker has its own package, D1 migration and [Wrangler configuration](wrangler.jsonc). It shares the [v1 validator](../src/telemetry/contract.ts) with the MCP. The site and the npm package receive no D1 credentials. Only explicit local consent permits counts from a new MCP session. The production client uses fixed HTTPS endpoints and has no pilot credential. The default Worker has no route, preview or usable database ID, and both the ingestion switch and daily allowance are off.

## Reproduce locally

Use Node 24. In the repository root install the locked dependencies and run `npm run build:node`. Then run the following inside `telemetry/`.

```sh
export WRANGLER_SEND_METRICS=false
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm test
npm run demo
```

Open `.local/demo.html` for an offline preview with fictitious data. The preview contains no client identifiers or credentials. Tests run the Worker in Miniflare with ephemeral databases, generated keys, a fixed clock and a test-only row counter. `npm run check` generates local binding types, checks TypeScript and runs [Wrangler in dry-run mode](https://developers.cloudflare.com/workers/wrangler/commands/workers/). The compatibility date matches the latest date supported by the pinned local workerd. To separately verify the migration on a fresh disposable local database, use `npx --no-install wrangler d1 migrations apply DB --local --persist-to .local/validation`.

## Remote synthetic pilot

The separate `wrangler.pilot.jsonc` binds the pilot database in the EU. Its entrypoint rejects all dashboard requests and requires an independent pilot secret on both POST routes. The test harness supplies it through stdin. The public MCP never receives that secret. Only synthetic packets are accepted for tests, with the country forced to unknown. Normal MCP requests cannot populate this database. The daily limit of 1,000 increments counts repeats and does not cap platform charges.

Use `node checks/pilot.mjs` from this directory after building the parent project. Provide the trial secret on stdin via a secure pipe. Never put it in command arguments. Review aggregate D1 counts, suppression and responses after each run. If erasure is pending, preserve the disposable test directory until the synthetic records have been removed. The pilot purges expired data during authenticated tests. It has no independent scheduled cleanup. The normal Worker has a daily maintenance handler, which must be scheduled and verified before live traffic.

Keep the dashboard closed until an operator-only Access policy is verified. Before accepting real data provision a separate database and keys, protect the private dashboard, test retention and alerts, review the privacy controls and obtain approval. Never point production at the pilot database or count test traffic in adoption metrics.

## Boundaries

- `POST /v1/counts` accepts at most 2,048 bytes and eight unit increments. Daily, monthly and ISO week keys are UTC. The client controls opt-in. The public ID proves neither consent nor identity. The server accepts only versions in `VERSIONS`. Requests can be fabricated, so results describe participating installations only.
- Country comes exclusively from [request.cf.country](https://developers.cloudflare.com/workers/runtime-apis/request/). Only a newly inserted first observation or active week contributes a country. A missing or unsupported country becomes `unknown`. The SQL view passes the label to the aggregate trigger without storing it in `seen`. The first transaction wins. [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/) roll back the entire batch on a failure.
- `POST /v1/delete` accepts only the local deletion secret. The Worker derives the ID and computes each keyed pseudonym, removes matching marks and marks affected days incomplete. It responds identically for valid proofs regardless of prior presence. Separate suppression keys block replay for 90 days. Withdrawal, reset and deletion are different operations. Disabling ingestion leaves erasure available.
- `GET /dashboard` requires HTTPS and HTTP Basic credentials with user `panel`. Use an independent, randomly generated 32-byte lowercase hex `PANEL_PASSWORD`. The page executes fixed aggregate queries, disallows filters, prevents caching and displays no per-installation rows. Keep the dashboard behind an identity-aware access policy with named operators before any remote pilot. Protect the original route too. Never share a credential in chat, source or URLs.
- Use a different `KEYRING` secret in each environment. Format it as comma-separated `v2:<64 lowercase hex>,v1:<64 lowercase hex>`, most recent first, at most four versions. Generate independent random keys. To rotate, first make the complete ring available to all instances, then promote the new key. Keep old versions for at least 90 days after the last old writer stopped. New traffic migrates matching keys transactionally. Dropping keys early can duplicate observations and prevent deletion. Keep all secrets out of version control and command-line arguments.

## Reading the panel

`coverage` starts empty. A missing or unverified day hides its affected intervals. After a closed UTC day has been reviewed for outages, dropped batches, abuse and deletion, an operator can insert that day with `verified=1`. Use `INSERT OR IGNORE` to preserve any earlier deletion flag. Record anomalies with `verified=0`. Do not certify a day from traffic volume alone.

The 28-day card counts distinct connected installation keys, even if they never made a successful query. Activity requires a successful eligible SEO operation. One installation may appear under several clients or versions. The panel suppresses breakdowns with small groups and small complements. Activation requires a verified new cohort and seven days of follow-up for the last member of the cohort. The MCP currently has no reliable new-install signal, so expect no real activation rate.

npm is independent. An operator can load reviewed seven-day npm snapshots into `npm_windows(cutoff,version,downloads)` using a UTC cutoff date, a public version and an integer count. The three latest closed cutoffs appear separately. Never add overlapping windows. No automatic requests to npm or other third parties are made by this Worker.

## Operations and recovery

`INGEST=on` and a positive `DAILY_LIMIT` are both required for counts. The allowance measures submitted increments, including repeats, and is enforced transactionally. The panel changes warning colors at 50% and 80%. The per-route burst limiter runs before D1. This is not a billing cap. Monitor [D1 rows read and written](https://developers.cloudflare.com/d1/platform/pricing/), storage, Worker CPU, request volume, rejected traffic, errors, and the rest of the account separately. Stop counts with `INGEST=off` and keep deletion operational. Validate alert delivery and test the approved budget before a pilot.

Schedule daily cleanup before opening the service to remove expired marks, suppressions and operational data. Keep product aggregates for at most 90 UTC days in this pilot pending an irreversibility review. Public npm snapshots expire after 13 months. Restore only to a quarantined copy with access and ingestion disabled. Reapply subsequent deletion requests from the authoritative ledger and run the purge before serving. If that ledger is incomplete, discard the restored analytics using [the recovery script](recovery/discard.sql) **only on that isolated copy**. Never resume with recovered marks of uncertain deletion status.

Before provisioning production, decide jurisdiction, separate production and staging, review privacy notices, key custody, access controls and budget. Automatic Worker logs and traces are intentionally disabled for these routes. Inspect the actual zone, edge and WAF logs, D1 diagnostics, Logpush, backups and recovery windows separately. Local execution cannot establish provider retention or production cost.

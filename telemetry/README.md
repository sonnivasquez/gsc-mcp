# GSC MCP telemetry · opt-in client and synthetic pilot

The Worker has its own package, D1 migration and [Wrangler configuration](wrangler.jsonc). It shares the [public v2 and private v1 validators](../src/telemetry/contract.ts) with the MCP. The site and the npm package receive no D1 credentials. Only explicit local consent permits counts from a new MCP session. The production client uses fixed HTTPS endpoints and has no pilot credential. The default Worker has no route, preview or usable database ID, and both the ingestion switch and daily allowance are off.

## Reproduce locally

Use Node 24. In the repository root install the locked dependencies and run `npm run build:node`. Then run the following inside `telemetry/`.

```sh
export WRANGLER_SEND_METRICS=false
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm test
npm run capacity
npm run demo
```

Open `.local/demo.html` for an offline preview with fictitious data. The preview contains no client identifiers or credentials. Tests run the Worker in Miniflare with ephemeral databases, generated keys, a fixed clock and a test-only row counter. `npm run check` generates local binding types, checks TypeScript and runs [Wrangler in dry-run mode](https://developers.cloudflare.com/workers/wrangler/commands/workers/). The compatibility date matches the latest date supported by the pinned local workerd. To separately verify the migration on a fresh disposable local database, use `npx --no-install wrangler d1 migrations apply DB --local --persist-to .local/validation`.

## Closed production maintenance

The [production configuration](wrangler.production.jsonc) runs [only maintenance](src/closed.ts). It has no routes, workers.dev endpoint, previews or active dashboard. Every HTTP request returns an empty 403 without reading the request, country or storage. Changing intake variables cannot enable the receiver. Keep the existing pilot and rehearsal separate.

The closed profile uses three distinct EU databases. The maintenance profile requires [statistics](migrations/) through 0002 on `DB`, [panel audit and maintenance](panel-migrations/) on `PANEL_AUDIT` and [erasure history](ledger-migrations/) on `ERASURE_LEDGER`. The general receiver additionally requires statistics migrations 0003 and 0004. Prepare it while the stores are empty and HTTP access remains closed. Closed maintenance never enqueues or copies suppressions from restored statistics. The ledger infrastructure persists independently. Each marker expires on its original date. The closed profile checks a dedicated, single-version `KEYRING` secret. Database IDs in the configuration provide no credentials. Never copy a pilot key into this environment.

The daily [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/) runs at 00:05 UTC daily. It purges expired data in statistics and the ledger independently even when intake is off. A failure in either job fails maintenance after the other job has settled. A single row in `retention_status` stores the latest success and failure timestamps independently. A failed job throws even if the status write fails.

* The checked-in schedule adds a [read-only probe](src/health.ts) every 15 minutes. It uses the same criteria as the CLI, checks all three databases, and fails the invocation on any anomaly. Only the daily job can purge or write the two timestamps. Verify both schedules in the deployed version. A local configuration or dry run proves neither deployment nor notification delivery.
* The Cloudflare [threshold monitor](https://developers.cloudflare.com/notifications/monitors/) counts sampled Workers Invocations for this script with `status != success`. One or more in a minute alerts the owner. A missed daily job can be detected when the probe observes a stale success. An outage stopping both triggers needs an independent check.
* From `telemetry/`, an authenticated operator can run `npm run verify:closed` to read the three **remote** databases. This manual check is separate from CI. Exit 0 means the latest success is recent, no failure is outstanding, the statistics tables, panel history and erasure ledger are empty, the expiry index exists, the country migration is recorded and all three panel guards are present. Exit 1 flags an anomaly, including a missing success, a timestamp more than one minute ahead or a success older than 26 hours. Exit 2 means the check could not read the state.
* Before switching to the general receiver, check the remote bindings, routes, deployment and pending migrations. Confirm the closed checks pass. Verify [0003](migrations/0003_delivery.sql) before [0004](migrations/0004_consent.sql) and apply only outstanding migrations to the authorized general statistics database. Migration 0004 requires empty activity and totals. If either contains data, stop and review it without clearing it or fabricating grants. The three trial profiles exclude 0004. Keep the maintenance entrypoint and both schedules in place.
* Run `WRANGLER_WRITE_LOGS=false npm run verify:prepared` against the **remote** closed stores after migration. This read-only check adds migration history, delivery tables, both queue triggers, empty declaration and first-observation tables, all four intake and retraction triggers, an empty queue and absence of panel faults. It returns no keys. It cannot verify authorization, alert delivery or protection of nonempty data. If a check fails, stop the cutover and keep maintenance in place. Retain the additive schema and investigate before retrying.
* The local suite rehearses closed maintenance, paused rights handling and return to maintenance with fake credentials and temporary databases. For a populated receiver, pause counts while keeping rights available. Never point a restored queue at the live ledger. Follow the recovery procedure below.
* On alert, keep intake closed. Check the deployed version, route and trigger configuration, bindings and migration state. Investigate unexpected records before changing data. Recheck after a successful scheduled run. A test notification checks delivery only.

Opening intake requires a separate deployment and review of owner-only Access, rights, recovery, audit controls and privacy notices. The closed entrypoint cannot serve rights requests after intake has ever been opened. Use the general receiver's intake switch for a pause that preserves those requests.

## Closed volunteer rehearsal

Run `npm run rehearse:volunteers` in this directory after building the parent project. CI runs it through `npm test`. The rehearsal creates temporary private builds and exercises consent, client eligibility, real OpenTelemetry counters and the separate volunteer Worker with ephemeral D1. It checks simultaneous claims, withdrawal, access, deletion and the exact seven-day boundary with simulated clocks. A separate race test runs the unmodified database trigger with the system clock.

The [volunteer configuration](wrangler.volunteers.jsonc) starts without a route, usable database or intake. Its separate database requires the base migration and [trial admission schema](volunteers.sql). Keep the trial schema out of the original pilot and production databases. The private build and receiver enforce the same window. The public package remains independent. The [closed trial checklist](../docs/volunteer-trial.md) is retained for reference. Version 1.4.0 uses only synthetic fixtures.

## Isolated Cloudflare rehearsal

The [rehearsal Worker](wrangler.rehearsal.jsonc) at `trial.gscmcp.dev` has an independent EU database, keyring, rate limiter and Access application. Its only operator uses the owner policy for `/dashboard`. The dashboard labels all observations as synthetic. The Worker never reads a country for this rehearsal. Ordinary clients and previously issued pilot keys cannot access any data route.

1. Check the account, dedicated database and Access application. Apply the base and trial schemas once to an empty database. Set all required secrets via protected input. Keep the manifest, test keys and owner information out of Git, frontend assets, URLs and logs.
2. Deploy closed first. Expect an Access redirect for the dashboard and 403 for unauthenticated POSTs. Only the test harness adds `X-GSC-Rehearsal` on data routes. Counts also require `X-GSC-Invitation`. Use distinct generated keys and a time-limited synthetic manifest. An earlier simulated start allows testing a live cutoff without reducing the 168-hour window.
3. During the approved window override ingestion and quota for that deployment only. Exercise two consenting disposable directories, including a decline, duplicate, attempted third identity, withdrawal, access isolation, deletion and replay. Check aggregated D1 counts without reading identifiers. Rejected requests must not consume the daily allowance.
4. At the deadline, confirm rejection with intake still enabled. Verify access and erasure independently. The authenticated, empty `POST /_purge` runs the scheduled retention routine against this rehearsal database only. Check that an expired fixture disappears and current suppressions remain.
5. Redeploy the checked-in settings with ingestion off and zero allowance. Verify the effective bindings, scheduled trigger, paused response, anonymous denial and zero linked activity. Retire temporary credentials and do not copy any rehearsal records into production.

## Capacity rehearsal

`npm run capacity` runs locally against an ephemeral D1 database. It calls the compiled MCP marker logic, simulates one UTC day and checks that deletion remains available after the daily allowance is exhausted. Linux CI runs this check. No Cloudflare credentials are required.

The 1,000-unit pilot allowance counts submitted metric increments, including duplicates. One HTTP request can carry several increments. For a successful directory with one connection and a separate successful operation, the following examples assume a stable version and no replays.

| Activity in the data directory | Increments per day | Complete directories per 1,000 increments |
| --- | ---: | ---: |
| First observation, one client | 7 | 142 |
| First observation, two clients | 8 | 125 |
| Returning within the same week and month | 2 | 500 |
| Returning in a new week within the month | 5 | 200 |
| Returning in a new week and month | 6 | 166 |

The rehearsal repeats a mix of one first observation, four same-week returns and five new-week returns per ten directories. That consumes 40 increments, so 250 complete directories fit and 1,000 would need 4,000 increments. The mix is an assumption. Different ordering can split a directory's connection and activity across accepted and rejected batches. Treat periods with dropped batches as incomplete.

The fixture seeds 90,000 connection marks with declarations and matching totals, checks both hidden and fully covered panel queries, purges one expired day and submits 2,000 batches. Timing on a laptop cannot establish Worker CPU or a maximum request rate. To isolate daily accounting, the local test raises only its own burst limit. The deployed [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) is approximate and scoped by location and route.

Before increasing traffic, review peak usage across the account and compare [Worker CPU and requests](https://developers.cloudflare.com/workers/platform/limits/), [D1 reads, writes and storage](https://developers.cloudflare.com/d1/platform/pricing/) and [alarm usage](https://developers.cloudflare.com/durable-objects/platform/pricing/). Include rejected requests, deletions, full panel refreshes and daily expiry in the estimate. A full 28-day card can scan up to 28,000 connection marks at the pilot allowance. Avoid automatic polling. Confirm edge deployment propagation after rotating test credentials before interpreting rejection codes as availability failures.

## Individual activity and erasure

Public notice 6 requires a new choice and retains notice 4's identity format. A previous choice cannot enable public sharing. Enter declines. Use a separate directory for each person. A participant can opt in once globally without a preliminary request.

The public client sends schema 2 with the notice number, language, affirmative action and UTC acceptance day until a 204 acknowledgement. The server records its UTC receipt day on the first accepted mark. It stores one declaration per derived key until withdrawal or expiry of the last linked mark. Repeated declarations do not extend retention. A missing declaration or a conflict gives 409. For the first 90 UTC days after acceptance the client can declare again with the next ordinary batch. From day 90 the wire contract rejects the old declaration even after the erasure marker expires. The client sends counts without a declaration only while active. A 409 then turns sharing off locally. After 90 UTC days without a send attempt, the local choice expires before dispatch. Resuming requires an explicit new choice. This records a client assertion and cannot authenticate a person. Isolated trials retain schema 1. The local receipt is editable and is never attached to counts or rights requests. Use `gsc telemetry pause` for an offline stop, or `gsc telemetry withdraw` to stop and request erasure in one action. The aliases `disable` and `delete` preserve their original behavior.

The client derives a read key from a random deletion key, then derives the public ID from the read key. Of these values only the ID travels with counts. Treat both keys as credentials. Never log request bodies or send keys to support.

- `POST /v1/access` accepts only the read key after explicit terminal confirmation. The receiver recomputes the ID and looks up unexpired activity across the active and previous server keys. Responses are private and uncached. The client validates the schema and limits each report to 1,024 marks and 192 KiB. An oversized report fails without truncation. Requests consume no daily increments, cannot delete and never compute a country.
- `POST /v1/delete` requires the deletion key and `id_version: 2` for these identities. Earlier trial identities retain deletion with the legacy format and have no read key. The server must support both formats before updating clients. Never retry a v2 erasure as legacy.
- Both routes remain available with ingestion paused. Keep the directory for manual retry if the receiver is unavailable. A public read includes current usage marks, their declaration and, while the first mark survives, its country and origin. Direct other rights requests to the private contact in the [notice](../PRIVACY.md).

## Remote synthetic pilot

The separate `wrangler.pilot.jsonc` binds the pilot database in the EU. Cloudflare Access covers only `/dashboard`. The Worker verifies the signed Access token against the configured issuer, application audience, expiration and exact owner email. The counts, access and deletion routes also require a separate pilot key. The test harness supplies it through stdin. The public MCP never receives that secret. Only synthetic packets are accepted for tests, with the country forced to unknown. Normal MCP requests cannot populate this database. The daily limit of 1,000 increments counts repeats and does not cap platform charges.

### Verify a private deployment

1. Confirm the active version, the pilot binding and the remaining UTC allowance. Check that anonymous dashboard requests redirect to Access and that `node checks/expiry.mjs status` reports a healthy daily alarm. Pass the private pilot key on stdin to both scripts. Never put it in command arguments.
2. After building the parent project, run `node checks/pilot.mjs` from this directory away from UTC midnight. It checks all three anonymous POSTs and an authenticated read with an unrelated key before submitting counts. A 403 with the correct credential can occur during propagation. Check the active deployment and repeat a read first. Never retry a write to diagnose a credential change.
3. The fixture submits **12 increments** including repeats. Two simulated clients share one directory. Expect exactly eight linked records and one unknown country contribution after the second migration. The read with an unrelated key stays empty. Withdrawal leaves the report unchanged. Erasure and replay must each leave an empty report.
4. Compare D1 aggregates before and after, with no other test traffic. Expect zero additional live marks, one additional suppression entry per active server key, unchanged verified coverage and zero known countries. Review any difference before writing again. Preserve the disposable directory if erasure is pending. When changing identity formats, also test a legacy synthetic connection, erasure and replay separately. Its two submitted increments should produce one grouped connection and no remaining activity.

The pilot uses one [Durable Object alarm](https://developers.cloudflare.com/durable-objects/api/alarms/) for its database. It stores only timestamps, wakes daily at 00:05 UTC and retries failed purges after 15 minutes. After deployment, supply the pilot key on stdin to `node checks/expiry.mjs start` to arm and verify the initial run. Repeat with `node checks/expiry.mjs status` to check the last run and next wake-up without changing the schedule. A deployment can take time to propagate. Check the result before repeating a maintenance command. Neither the CLI nor regular ingestion can start a timer.

Store `ACCESS_EMAIL`, `ACCESS_ISSUER` (the exact HTTPS team origin) and `ACCESS_AUD` in Worker secrets. Configure an Access Allow rule for the same single email, then check that anonymous dashboard requests redirect and unauthenticated POSTs return 403 without redirects. Verify the owner session independently. Basic authentication is for the isolated local Worker. The pilot rejects Basic credentials. The normal Worker has a separate daily maintenance handler. Verify scheduling for each environment. Before accepting real data provision a separate database and keys, protect the private dashboard, test retention and alerts, review the privacy controls and obtain approval. Never point production at the pilot database or count test traffic in adoption metrics.

## Owner sign-in and recovery

From `telemetry/`, set `ACCESS_ISSUER` to the expected HTTPS team origin without a trailing slash and run `npm run verify:access`. The [anonymous check](checks/access.mjs) sends a single GET to each synthetic dashboard without cookies, credentials or redirect following. It requires a 302 to the expected Access team, application and return path. It never logs a challenge URL. Exit 1 means at least one check failed. Exit 2 means the team origin is invalid. This tests routing only.

1. Check the exact owner and [MFA policy](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/mfa-requirements/) on both dashboards. Keep an independent administrative session available. The owner should enroll their authenticator directly in the [Access App Launcher](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/independent-mfa/). Keep the QR, codes, cookies and enrollment key private.
2. Start a fresh sign-in for each dashboard. Verify that the challenge blocks access until completed, then confirm the synthetic panel and its matching Access event. Reloading a panel with a [valid session](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) can skip login. Record only time, panel and outcome.
3. For a recovery rehearsal, locate the owner's MFA devices in Zero Trust under Team & Resources → Users. If the owner already has a protected backup, test it in a fresh session with the primary device set aside. Document the result separately from administrative recovery. Never remove the only working factor to simulate loss.
4. In a confirmed loss, verify the owner independently. With authorization, revoke affected sessions, remove the lost Access authenticator from the user record and have the owner re-enroll. Check the new factor on both applications and confirm prior sessions no longer grant access. Keep the owner policy in force throughout. Cloudflare dashboard account recovery is separate.

For each application, match the [Access authentication event](https://developers.cloudflare.com/cloudflare-one/insights/logs/dashboard-logs/access-authentication-logs/) to the expected owner, application, decision and time. Check the [session identity](https://developers.cloudflare.com/cloudflare-one/team-and-resources/users/users/) and expiry while it is active. Confirm the private page actually renders with synthetic data. Authentication logs only cover login decisions. An open tab may continue displaying a previously loaded page after expiry. Use a fresh navigation to check the next request. Treat a missing event as unconfirmed. Do not infer a denial or a successful login from a redirect, a Worker invocation or a device's last use.

The [local session tests](checks/local.mjs) use one simulated owner and issuer with distinct application audiences. Each dashboard must reject the other's assertion and expired assertions, and accept its own valid assertion with ingestion closed. These tests run without live Cloudflare credentials.

## Pilot diagnostics

The pilot panel explicitly labels synthetic data and shows daily increments consumed and how many of the last 28 closed UTC days are verified. A dash indicates insufficient coverage or a small group. Never certify test days to make those charts populate.

The private harness reports a bounded `X-GSC-Pilot-Reason` for selected failures. Public submissions and the normal client receive no diagnostic details.

| Reason | Check |
| --- | --- |
| `paused`, `settings` | Check the active deployment, ingestion switch, daily limit and secret bindings. Never print the values of secrets. |
| `burst`, `quota` | Allow the burst window to clear or wait for the UTC daily reset. |
| `storage`, `limiter`, `receiver` | Inspect aggregate D1 and Worker metrics by time, version and status. Preserve the deletion key on failure. |
| `expiry`, `expiry-busy` | Check the alarm status after propagation. The Worker reacquires the timer once for explicitly retryable errors. It skips retries on overload. |

Compare the Worker execution outcome with the HTTP status. A handled 503 can have a successful execution outcome. Avoid attributing an outage to CPU, D1, or deployment propagation from the HTTP status alone. Keep raw exceptions, request bodies and JWTs out of logs. During a stability check, space synthetic runs apart, check deletion and suppressed replays in each run, then compare aggregate D1 totals with the starting values.

## Boundaries

- `POST /v1/counts` accepts at most 2,048 bytes and eight unit increments. Daily, monthly and ISO week keys are UTC. The client controls opt-in. The public ID proves neither consent nor identity. The server accepts only versions in `VERSIONS`. Requests can be fabricated, so results describe participating installations only.
- Country comes exclusively from [request.cf.country](https://developers.cloudflare.com/workers/runtime-apis/request/). Only a newly inserted first observation contributes a country. Apply [migration 0002](migrations/0002_first_country.sql) before using the new receiver. It removes prior weekly country breakdowns and keeps weekly activity counts. A missing or unsupported country becomes `unknown`. Public migration 0004 links country and origin in `first_groups` under the same derived key for the lifetime of the first mark, at most 90 days. This enables access and subtraction without weekly country tracking. The first transaction wins. [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/) roll back the entire batch on a failure.
- `POST /v1/delete` checks the deletion secret using the identity format described above. The Worker derives the ID and computes each keyed pseudonym, removes matching marks and marks affected days incomplete. It responds identically for valid proofs regardless of prior presence. In the general store, triggers subtract the matching base, country and origin contributions, drop empty groups and remove linked evidence in the same transaction. Daily budget and coverage have no directory key. The daily purge keeps today's UTC budget and yesterday's for quota review. It keeps the 63 closed UTC days read by the dashboard plus today's coverage flags. Withdrawal invalidates affected days within that window and removes matching marks across the full product retention period. Separate suppression keys block replay for 90 days. Only withdrawal and its alias send deletion keys. Disabling ingestion leaves read and erasure requests available.
- Every `GET /dashboard` requires the configured owner’s [signed Access assertion](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/). The origin checks the issuer, audience, signature, application token type, subject, expiry and owner. Configure the matching Access policy at the edge with independent MFA. Basic credentials and email headers cannot grant access. The local tests use a disposable issuer and do not contact Cloudflare. The page executes fixed aggregate queries, disallows filters, prevents caching and displays no per-installation rows.
- Use a different `KEYRING` secret in each environment. Format it as comma-separated `v2:<64 lowercase hex>,v1:<64 lowercase hex>`, most recent first, at most four versions. Generate independent random keys. To rotate, first make the complete ring available to all instances, then promote the new key. Keep old versions for at least 90 days after the last old writer stopped. New traffic migrates matching keys transactionally. Dropping keys early can duplicate observations and prevent deletion. Keep all secrets out of version control and command-line arguments.

## Administrative evidence

The general receiver requires an isolated `PANEL_AUDIT` database with its [own migrations](panel-migrations/). All three D1 bindings in the default configuration are distinct local placeholders. Never apply that migration to the statistics database or map the bindings to the same database. The separate synthetic entrypoints retain their own configurations. A signed view generates a fresh random reference, UTC timestamps, the single operator role `owner`, action and result. The first write precedes the analytics query. A failed write at either stage prevents display. A rendered event records page generation without asserting delivery. Denials before authorization belong in the Access log. Unpaired starts call for investigation. Ingestion and rights requests do not write this archive.

The [integrity migration](panel-migrations/0003_panel_integrity.sql) records a separate 128-bit reference derived from the verified application assertion. It links views under the same assertion without storing the token, identity nonce or email. The reference changes on token renewal. It cannot prove a user's sign-in time, sign-out time or successful MFA challenge. Restrict this operational metadata to authorized reviewers. Keep it separate from installation counts.

The database rejects edits, deletes, replacement inserts and terminal events without a matching open view. The `panel_audit_health` view counts records missing a reference, failed reads, and authorizations missing an outcome after five minutes. Check the aggregate with `SELECT * FROM panel_audit_health`. Treat unpaired events as incomplete evidence and investigate failures. The general receiver checks these counts every 15 minutes and leaves a single failure timestamp in the statistics database if the archive cannot record even the first write. This signal contains no session or request details. Treat it as an open incident until reviewed. A successful view does not clear it. Historical failed views remain visible. Preserve evidence and review the failure history before deciding on an acknowledgment policy. Triggers do not protect against privileged schema changes or time travel. Establish independent retention, authorized expiry, external alerting and an integrity check before the first real view.

### Private evidence rehearsal

The [export tool](checks/archive.mjs) runs on synthetic data. Supply a new file in an existing private directory, store the printed SHA-256 digest separately, then verify the copied file with that digest. The file contains panel authorization and outcome events, with random view and pseudonymous session references. The tool checks allowed fields and pairings, rejects more than 10,000 events, refuses overwrite and creates files with mode 0600. The remote drill checks that the second snapshot retains the first snapshot's events. Exit 1 signals an unpaired or failed view. Exit 2 signals invalid evidence or an I/O error.

```sh
node checks/archive.mjs --synthetic .local/panel-sample.json
node checks/archive.mjs --verify .local/panel-sample.json "$INDEPENDENT_SHA256"
```

Keep copies and digests under separate control. The local exporter has no upload destination. Never send erasure markers or request contents to this archive.

### Independent R2 rehearsal

Run the [R2 check](checks/archive-r2.mjs) manually from `telemetry/`. It uses the account in the closed configuration and a private, EU-jurisdiction [R2 Standard](https://developers.cloudflare.com/r2/pricing/) bucket. The Worker has no R2 binding. Restoring any D1 leaves the object and its local checksum outside that restore. The same account can still administer both services and change the rules.

```sh
# Read the bucket policy without reading or creating objects.
node checks/archive-r2.mjs --check
# After checking quota and authorization, create ONE synthetic view and read it back.
node checks/archive-r2.mjs --remote-synthetic
# Use the returned UUID to repeat retrieval without writing another object.
node checks/archive-r2.mjs --verify "$UUID"
```

The preflight checks the storage class, disabled r2.dev access, absence of custom domains and the exact rules using the pinned Wrangler version. A change in the CLI format can fail this check. Review the rules before retrying. The upload accepts no input file. It generates a fresh paired view in a local emulator and saves its SHA-256 digest in `.local/r2-<UUID>.sha256` with mode 0600 before writing `gsc-mcp-audit-vault/synthetic/<UUID>.json`. On interruption, identify the new receipt and use read-only verification first. Each successful retrieval checks the digest, schema and pairing. Temporary copies are removed.

Only the `synthetic/` prefix has a [one-day lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) against deletion and overwrite and a [seven-day expiry](https://developers.cloudflare.com/r2/buckets/object-lifecycles/). Removal is asynchronous. These are rehearsal settings. Verify removal through the object inventory and retain the receipt independently until the review is complete. A real archive requires approved retention, independent access controls, a protected copy of the digests, tested retrieval and monitoring for missing exports. The 15-minute maintenance check reads only D1 and never exports panel data.

Before any production use, verify the private mapping of the owner role, session correlation, independent archive access, retention and integrity, and an alert for failed writes or unpaired events. A local D1 table alone cannot demonstrate immutable storage, provider session history, direct database changes or mailbox access. Keep audit storage and its lifecycle separate from the 90-day product tables and never include participant data in operational evidence.

## Reading the panel

`coverage` starts empty. A missing or unverified day hides its affected intervals. After a closed UTC day has been reviewed for outages, dropped batches, abuse and deletion, an operator can insert that day with `verified=1`. Use `INSERT OR IGNORE` to preserve any earlier deletion flag. Record anomalies with `verified=0`. Do not certify a day from traffic volume alone.

The 28-day card counts distinct connected installation keys, even if they never made a successful query. Activity requires a successful eligible SEO operation. One installation may appear under several clients or versions. The panel suppresses breakdowns with small groups and small complements. Activation requires a verified new cohort and seven days of follow-up for the last member of the cohort. The MCP currently has no reliable new-install signal, so expect no real activation rate.

npm is independent. An operator can load reviewed seven-day npm snapshots into `npm_windows(cutoff,version,downloads)` using a UTC cutoff date, a public version and an integer count. The three latest closed cutoffs appear separately. Never add overlapping windows. No automatic requests to npm or other third parties are made by this Worker.

## Operations and recovery

`INGEST=on` and a positive `DAILY_LIMIT` are both required for counts. The allowance measures submitted increments, including repeats, and is enforced transactionally. The panel changes warning colors at 50% and 80%. Treat those as local indicators. For a separate Cloudflare monitor, filter Workers Invocations to the exact pilot script name and HTTP response status >= 500, then alert on a count >= 1 over one minute. Invocations can be sampled. Check delivery to the approved recipient and monitor quota separately. The per-route burst limiter runs before D1. This is not a billing cap. Monitor [D1 rows read and written](https://developers.cloudflare.com/d1/platform/pricing/), storage, Worker CPU, request volume, rejected traffic, errors, and the rest of the account separately. Stop counts with `INGEST=off` and keep deletion operational. During rollout an older version may still accept requests. Confirm the cutover with an authenticated synthetic count (503) and deletion (204), then verify D1 before reporting ingestion stopped. Validate alert delivery and test the approved budget before a pilot.

Daily cleanup must remove expired marks, suppressions and operational data. Keep product aggregates for at most 90 UTC days in this pilot pending an irreversibility review. Public npm snapshots expire after 13 months.

### Recovery of deleted activity

The general receiver needs [0003](migrations/0003_delivery.sql), [0004](migrations/0004_consent.sql) and a separate D1 binding named `ERASURE_LEDGER` with the [ledger migration](ledger-migrations/0001_erasure.sql). Keep it outside the statistics restore operation. Only the general receiver can mirror a withdrawal. The closed maintenance profile can check the separate ledger and expire markers. The pilot and trial have no ledger binding. The default configuration and tests use local databases only.

1. Each suppression adds a pending reference inside the same [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) as removal. The ledger stores only the versioned derived key and the original expiry. A manual retry under a rotated key preserves the current block's expiry.
2. The receiver returns 204 only after checking the mirror for every writer key. A mirror failure returns an empty 503 after local erasure. The client keeps its private key for a manual retry. Scheduled delivery uses the existing derived marker. It never needs to fetch or retransmit a deletion secret.
3. The general 15-minute check retries up to 32 pending keys and fails if any remain, if the ledger is unavailable or if queue or retraction guards are missing. Both the closed and general receivers run daily expiry independently in each store. If one fails, the other still finishes and the job reports failure. After both succeed, the general receiver checks delivery and compares counts. Investigate failures with aggregate counts, without logging keys. Separate D1 batches cannot commit atomically across databases.
4. Before recovery, establish a consistent cutoff, drain pending writes and compare **all current keys and expiries** with the independent ledger. Equal counts alone are insufficient. If a source was lost with deliveries outstanding, assume incomplete history. Never let a restored queue write to the authoritative ledger.

Restore only to a quarantined copy with access and ingestion disabled. Keep the authoritative deletion history separate from the snapshot. Verify its completeness through the recovery cutoff, including all writer key versions. Merge suppression rows into the copy, retaining the later expiry for each key, and run [reconciliation](recovery/reconcile.sql) in the same D1 batch. This removes matching marks and invalidates coverage for affected days. On a 0004 snapshot this also retracts contributions and removes their linked evidence. Verify the schema and triggers before using a recovered copy. Run the purge, verify the result and reconcile any later deletions before serving. If the history is incomplete, discard the restored analytics using [the fallback script](recovery/discard.sql) **only on that isolated copy**. Never resume with recovered marks of uncertain deletion status. The local tests simulate both outcomes without invoking provider recovery.

Before opening production intake, confirm jurisdiction and separation from staging. Review privacy notices, key custody, access controls and budget. Automatic Worker logs and traces are intentionally disabled for these routes. Inspect the actual zone, edge and WAF logs, Access authentication logs, D1 diagnostics, Logpush, backups and recovery windows separately. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) has a separate recovery window of up to 30 days on Workers Paid and seven days on Free. Include this residual window after erasure and expiry in the notice. The [EU jurisdiction](https://developers.cloudflare.com/d1/configuration/data-location/) applies to D1 storage and execution. Assess edge processing, administration, support and onward transfers separately. Review the [Cloudflare DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) and applicable transfers before processing real data. Local execution cannot establish provider retention or production cost.


## Isolated recovery drill

Run the local tests first. The separate command below **writes to Cloudflare** and uses the project account's D1 allowance. Review the active account, available quota and authorization. Use an operator session with D1 write access and keep Wrangler diagnostics private.

```sh
cd telemetry
node checks/recovery-drill.mjs --remote-synthetic
```

The [manual drill](checks/recovery-drill.mjs) takes no existing database name, dump, credential or bookmark. It creates three temporary EU databases with a random prefix and no Worker deployment. One simulates a quarantined snapshot, one holds suppression entries for two writer versions derived from an isolated local withdrawal, and one checks audit pairing. The drill writes two synthetic evidence files under `.local/` and prints their digests. It verifies the [independent copy](checks/archive.mjs) against the untouched archive after restoring the snapshot. The script tests [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) only on the new snapshot. It verifies the older rows reappear, replays the separate ledger twice, removes expired marks, checks integrity and tests the incomplete-history fallback. This checks recovery mechanics with fixtures. It does not create a permanent deletion archive or test a live cutover.

Cleanup checks each generated name and UUID before deleting the disposable resources and then checks the account inventory. On interruption, check for leftovers using the printed run prefix and correlate IDs against the creation events. Never remove resources by prefix alone. Preserve sanitized counts, UTC times and the audit outcome. Keep personal addresses, request data and access credentials out of the evidence.

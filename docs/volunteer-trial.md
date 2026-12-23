# Closed telemetry trial

> The 1.4.0 release uses [synthetic validation](release-checklist.md#140-rehearsal) only. This reference describes a possible future trial. There is no live enrollment. The rehearsal hostname and database are reserved for synthetic traffic. Provision a separate environment and review the private client destination before any future distribution.

The private client and volunteer Worker enforce two invitations for a shared 168-hour window. This checklist covers a proposed trial. The public npm package keeps its global opt-in with no invitation or country requirement. The live synthetic receiver rejects ordinary MCP requests. Keep all three environments separate.

## Decide whether to proceed

Keep the signed decision and all supporting material private. A missing or expired decision leaves enrollment closed. Record the candidate digest, operator, jurisdiction, permitted distribution channel, two client families, start and end instants, evidence reviewed, reviewer and next review. Specify a single time zone and a half-open window of seven days. A connection at the end instant is already outside the window.

1. Confirm which processing activities require registration or notification and document the result. Cover the invitation list and the rights mailbox independently of usage. Check processor terms, places of processing, remote access, transfers, provider retention and safeguards. Publish a matching, accessible notice before asking for consent.
2. Verify who can receive and send privacy mail. Test the reply address without exposing a personal mailbox. Document a secure alternative for requests without local keys. Separate the record of consent, records of operator access, usage marks and correspondence. Give each its own retention, review and deletion procedure.
3. Test control of administration, D1 access, audit retention, incident handling, scheduled cleanup and recovery. Ensure subsequent erasures survive any restore or discard the isolated copy. Keep the independent rights routes available during an ingestion pause.
4. Verify the dedicated environment and distribution path with synthetic fixtures first. Use separate storage and credentials, never the synthetic harness credential. Admission must be verified locally before any usage request. Do not infer eligibility from a country estimate received at the server. Verify refusal for missing, expired, revoked and out-of-scope invitations, both before dispatch and at the receiver. Do not publish the limited build on a public channel.
5. Obtain explicit approval for the actual dates and scope. Distribution and installation cannot constitute consent. Do not collect identity documents in the MCP or add personal information to an event.

## Prepare the isolated copy

Use the [offline rehearsal](#reproduce-without-volunteers) first. Only prepare real invitations after the decision above.

1. From a clean checkout, install the locked dependencies and run `npm run build:node`. Run `node telemetry/prepare-trial.mjs "$START_UTC" "$FIRST_CLIENT" "$SECOND_CLIENT"` with a UTC instant at whole-second precision such as `2026-12-14T05:00:00Z` and two distinct families from `codex`, `cursor`, `vscode`, `claude_code`, `claude_desktop` and `opencode`. The example date is for a fixture. Verify the actual MCP names map to the selected families. The end is exclusive and fixed regardless of when each person joins.
2. The command prints a new private directory under `telemetry/.local/`. Its `client/` copy is marked private and contains only the schedule and invitation hashes. Verify its digest and install its locked dependencies with `npm ci --omit=dev --ignore-scripts` inside that copy. Keep the parent directory private. Never publish the copy, upload the parent directory as an artifact or reuse credentials across rehearsals.
3. Configure a separate volunteer Worker from [the closed template](../telemetry/wrangler.volunteers.jsonc) with its own EU database, keyring, rate limiter, approved daily allowance, daily cleanup and owner-only Access policy on `trial.gscmcp.dev/dashboard`. Apply [the base schema](../telemetry/migrations/0001_local.sql) then [the trial schema](../telemetry/volunteers.sql) to that database. Use the entire `receiver.json` as the `TRIAL_MANIFEST` Worker secret via protected input. Keep request headers and bodies out of logs. Verify private deployment, denial, the cleanup schedule and independent rights routes with disposable data before enabling real intake. The template has intake off, no route and no live bindings.
4. Provide each participant the verified client copy and only their own family's `.gsc-telemetry.json.trial-key` over a private channel. It is a bearer credential. The first successful claim wins, so stop and investigate a suspected copy. Place the unmodified 64-byte file in a dedicated, owner-only `GSC_DATA_DIR` with file mode `0600` or equivalent owner ACLs. Never use a token in a URL, shell argument, MCP setting or email. Point the MCP client at the private `node /absolute/path/to/client/dist/index.js serve` with that same data directory. Use the same private entry point for all CLI commands. The general npm command has separate preferences and endpoints.
5. During the window, interactive setup or `node dist/index.js telemetry enable` from the private copy offers the single optional choice. Reconnect after accepting. A missing invitation, an unmatched client family or an expired window stops counts locally. There is no eligibility lookup. Only counts carry the invitation header. The receiver checks the credential and declared family dimensions before using an optional country estimate. D1 binds one derived installation key per slot in the same transaction as the counts. A client name is self-reported. The two slots bound accepted installations, and cannot establish a person's identity or device ownership.

## Run and stop

Use private directories controlled by each participant. Check that setup offers a single optional choice, declining preserves functionality and unattended setup cannot agree. Use the [usage controls](../PRIVACY.md) to review the decision locally. Do not request raw reports or identifiers by email.

| Scenario | Required observation |
| --- | --- |
| Before start, after end or outside the approved group | No outbound usage request, even from an already running session. |
| Enter or decline | No ID, country lookup or counts. No repeated prompt in the same directory. |
| Accept and reconnect | A successful operation counts once per applicable period. Repeated work cannot create extra installations. |
| Withdraw | Sharing stops offline. Explicit access still works for eligible keys. A missing key follows the private support process. |
| Delete while paused | An interrupted request stays pending for manual retry. Confirmation and replay leave no linked activity. |
| Close | Stop counts, revoke distribution, keep access and erasure working, verify expiry and account for remaining recovery history. |

Stop early on unexpected recipients, secret exposure, unauthorized activity or disclosure, invalid enrollment, missing audit evidence or a failed rights path. Set `INGEST=off` to stop all intake or change only the affected seat's `revoked` flag to true in the Worker secret. Check propagation. Never reorder or replace seats, extend the window or recycle a slot. Remote revocation blocks receipt. There is no background revocation lookup, so also disable locally or remove the invitation file to stop attempts immediately. Preserve minimal evidence securely, assess notification deadlines and document the corrective action. Require a new decision before resuming.

The client interrupts in-flight requests at the deadline and retires the local choice on the next preference check. The Worker and database independently reject late batches. Erasure unlinks a seat without reopening it. Daily cleanup removes expired seats. Retain the private client and its preference file for explicit access and deletion for up to 90 days after the last attempted submission. Never resume intake on a restored copy. Discard trial seat bindings along with restored analytics if erasure history cannot be established.

Record pass, failure or inconclusive for each scenario. With two participants, the adoption dashboard must suppress the small groups. Do not lower its threshold, certify synthetic days or interpret hidden results as zero. Keep feedback voluntary. Do not link a participant's name or contact details to a client family, key or event.

## Reproduce without volunteers

After the [local setup](../telemetry/README.md#reproduce-locally), run `npm run rehearse:volunteers` in `telemetry/`. The isolated test simulates two daily connections with successful operations, one per directory, within the same ISO week and month. It expects 14 accepted batches and 38 increments. Timing across week or month boundaries changes those numbers. These figures describe the fixture only.

The test uses real admission code and simulated participants, dates and country labels. It cannot establish real distribution controls, participant location, legal compliance, mailbox confidentiality or provider backup expiry.

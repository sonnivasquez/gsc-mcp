# Closed telemetry trial

This is an operator checklist for a proposed trial. The public npm package has no invitation check or seven-day cutoff. The live synthetic receiver rejects ordinary MCP requests. Keep both separate from a future volunteer deployment.

## Decide whether to proceed

Keep the signed decision and all supporting material private. A missing or expired decision leaves enrollment closed. Record the candidate digest, operator, jurisdiction, permitted distribution channel, two client families, start and end instants, evidence reviewed, reviewer and next review. Specify a single time zone and a half-open window of seven days. A connection at the end instant is already outside the window.

1. Confirm which processing activities require registration or notification and document the result. Cover the invitation list and the rights mailbox independently of usage. Check processor terms, places of processing, remote access, transfers, provider retention and safeguards. Publish a matching, accessible notice before asking for consent.
2. Verify who can receive and send privacy mail. Test the reply address without exposing a personal mailbox. Document a secure alternative for requests without local keys. Separate the record of consent, records of operator access, usage marks and correspondence. Give each its own retention, review and deletion procedure.
3. Test control of administration, D1 access, audit retention, incident handling, scheduled cleanup and recovery. Ensure subsequent erasures survive any restore or discard the isolated copy. Keep the independent rights routes available during an ingestion pause.
4. Verify the dedicated environment and distribution path with synthetic fixtures first. Use separate storage and credentials, never the synthetic harness credential. Admission must be verified locally before any usage request. Do not infer eligibility from a country estimate received at the server. Verify refusal for missing, expired, revoked and out-of-scope invitations, both before dispatch and at the receiver. Do not publish the limited build on a public channel.
5. Obtain explicit approval for the actual dates and scope. Distribution and installation cannot constitute consent. Do not collect identity documents in the MCP or add personal information to an event.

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

Stop early on unexpected recipients, secret exposure, unauthorized activity or disclosure, invalid enrollment, missing audit evidence or a failed rights path. Pause ingestion, preserve minimal evidence securely, assess notification deadlines and document the corrective action. Require a new decision before resuming.

Record pass, failure or inconclusive for each scenario. With two participants, the adoption dashboard must suppress the small groups. Do not lower its threshold, certify synthetic days or interpret hidden results as zero. Keep feedback voluntary. Do not link a participant's name or contact details to a client family, key or event.

## Reproduce without volunteers

After the [local setup](../telemetry/README.md#reproduce-locally), run `npm run rehearse:volunteers` in `telemetry/`. The isolated test simulates two daily connections with successful operations, one per directory, within the same ISO week and month. It expects 14 accepted batches and 38 increments. Timing across week or month boundaries changes those numbers. These figures describe the fixture only.

The test simulates the invitation window, clock and ingestion pause. It cannot establish real distribution controls, participant location, legal compliance, mailbox confidentiality or provider backup expiry.

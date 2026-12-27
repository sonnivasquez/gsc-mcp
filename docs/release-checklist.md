# Release checklist

Use this checklist for a new release of your fork. It describes checks to perform, not the status of a previous release.

## Before building

- Choose your own npm package name and GitHub repository. Review the fork adaptation notes in [release automation](release-automation.md).
- Update the version consistently in `package.json`, `package-lock.json`, `manifest.json`, `server.json`, `src/version.ts`, the bundled skill and `web/src/lib/package-info.ts`.
- Follow [English release notes](release-automation.md#english-release-notes). Run `npm run notes:prepare` with local Codex or pass reviewed JSON with `--stdin`. Check the English wording and planned UTC date in `CHANGELOG.md`. Run `npm run notes:sync` after edits and commit the generated `web/src/data/releases.json` with the changelog.
- Preserve [LICENSE](../LICENSE) and [NOTICE](../NOTICE), and review the package's `files` allowlist.
- Check the public files, Git history and release assets for credentials, real property data, local diagnostics and private documentation. `.gitignore` only affects untracked files.

## Local validation

```bash
npm ci
npm run notes:check
npm run typecheck:node
npm run test:node
bun --test test
sh scripts/test-mcp.sh dist/index.js node
sh scripts/test-mcp.sh dist/index.js bun
```

The Node test script builds `dist/` before running tests. The MCP smoke checks use local capability discovery; they do not need a Google account.

For the website, run these from `web/`:

```bash
npm ci
npm run typecheck:node
npm run design:check:node
npm run build:node
```

## 1.4.0 rehearsal

- Download the published baseline with `npm pack --ignore-scripts @sonnivasquez/gsc-mcp@1.3.2` outside the checkout. From the built 1.4.0 checkout, run `node scripts/release-candidate.mjs prepare /absolute/path/to/candidate` in a fresh directory outside the repository. Use this same directory for `node scripts/release-install.mjs /absolute/path/to/candidate` and `node scripts/rehearse-1.4.mjs /path/to/sonnivasquez-gsc-mcp-1.3.2.tgz /absolute/path/to/candidate`.
- Compare the SHA-256 printed by both checks. The offline rehearsal checks the baseline integrity, candidate commit and all packed files against the checkout. It uses installed dependencies to test upgrade, rollback and consent in fresh, existing and custom directories. Omitting the candidate directory builds a disposable package for development only.
- Before switching from maintenance, run [the closed database checks](../telemetry/README.md#closed-production-maintenance) with the receiver still unreachable. Keep traffic disabled until access, alerting, recovery, privacy and publication decisions are recorded.
- Confirm the installed CLI is off by default, shows a fictional preview without generating an ID and requires an interactive opt-in. Before publication verify the private dashboard, scheduled retention, incident alerts, removal of synthetic-only restrictions on a separate production database, the privacy notice and the controller’s approval for real intake. Never publish the pilot key or include synthetic records in production metrics.
- Use synthetic data only for 1.4.0 validation. Run `npm run rehearse:volunteers` in `telemetry/` for the offline fixture. Use the existing [isolated rehearsal](../telemetry/README.md#isolated-cloudflare-rehearsal) evidence for the synthetic pilot. Check the exact cutoff, rejection of a third identity and suppression of small groups. No participant recruitment or seven-day wait is required.
- Before enabling real intake, record the responsible operator, applicable markets, transfer safeguards, recipient and processor terms, contact handling, residual recovery window and decision for each distribution channel. Confirm that the published notice matches the CLI in each language, the rights channel works and a restore cannot revive erased records. Keep unresolved markets outside intake. A country estimate received after consent cannot screen a transfer in advance.
- Before using notice 6, verify the deployed receiver supports read keys and both deletion formats. Check access during pause, withdrawal with manual retry, erasure, replay, receipt cleanup and migration from notices 4 and 5 with synthetic data. Verify declaration acknowledgement, expiry, removal and subtraction from shared totals. Verify no access by ID alone, no records from other directories and no activity after deletion. Keep the pilot private. Review closed privacy correspondence manually at 30 days, documenting any necessary legal hold separately.
- Keep additional [pilot diagnostics](../telemetry/README.md#pilot-diagnostics), backup device sign-in and live administrator recovery drills separate from release validation. Keep exact deployment IDs, aggregate test results and privacy decisions in the private release record.
- The initial draft came from `fixtures/release-1.4.0.json`. Review the UTC date and final text in `CHANGELOG.md`, then run `npm run notes:sync` and `npm run notes:check`. Verify the website and npm README against the chosen build.

- Confirm the [country migration](../telemetry/migrations/0002_first_country.sql) and [public consent migration](../telemetry/migrations/0004_consent.sql) after 0003 on the empty statistics store. Confirm the [panel integrity migration](../telemetry/panel-migrations/0003_panel_integrity.sql) on the separate panel database. Test the first country rollup and a later active week without a country lookup. Verify that activity totals remain available.
- While closed, run `npm run verify:closed` from `telemetry/` before migration and `npm run verify:prepared` afterwards. Review the [isolated recovery drill](../telemetry/README.md#isolated-recovery-drill) evidence. Document the operator’s independent factor and recovery procedure without widening the policy. Confirm a formally approved rights mailbox with documented provider safeguards, delivery and reply tests, the responsible party's contact details and the approved transfer record before opening intake.
- Check the general dashboard with a signed owner assertion and reject unauthenticated, expired, wrong-owner and wrong-audience requests. Verify separate Access MFA, matching owner policy and independent audit storage. Deny display on archive outage and verify alerting, integrity and coverage of direct operator actions. Test restoration with the current suppression ledger, key rotation and expiry in isolation.
- Publish the approved bilingual notice before distributing a CLI that offers this choice. Verify both `/telemetry` and `/telemetry#es` on the live domain with matching contents, contact, privacy policy and rights commands. An offline candidate only validates the build.

## Candidate and publication

- Check the sitemap against the final Git history on `main`. A squash merge on a later date can change page timestamps. Run `npm run sitemap:node` from `web/` with full history and review any changes to `web/public/sitemap.xml`.
- Require successful CI for the exact release commit, including Node 24 on Linux, Windows and macOS and the Linux Bun job. A web-only correction can skip those jobs. Verify that they ran before starting the rehearsal.
- Build and review the tarball. Install and test those same bytes before publishing.
- Check the OIDC exchange on `main` with `check_auth=true` and `stage=false`. Confirm the publishing job was skipped.
- Review the workflow rehearsal with both switches off before enabling publication.
- Configure npm publishing for your own repository and package. Never publish under the original maintainer's namespace.
- Authorize both publications explicitly with `check_auth=false` and `stage=true`. This single dispatch publishes to npm and starts automatic GitHub finalization.
- Monitor both workflows. Let the [automatic retries](release-automation.md#ci-and-retries) finish before intervening. Confirm the npm version, UTC publication date, integrity, installation and GitHub release notes and assets for the same candidate. Use manual finalization only for recovery.
- After npm verification, complete the [official MCP Registry update](release-automation.md#official-mcp-registry). Confirm that both the exact release and latest are active with the matching npm package. Record the result independently of the GitHub release.
- Deploy the website separately with your own Cloudflare account and domain, then verify the actual deployed pages.

If a publication request fails, check whether the exact version already reached npm before retrying. Do not rebuild different bytes under the same release identity.

See [release automation](release-automation.md) for the workflow boundaries and [website development](../web/README.md) for local web checks.

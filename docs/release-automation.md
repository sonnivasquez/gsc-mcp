# Release automation

One authorized dispatch publishes to npm and starts GitHub release verification. A push or merge cannot publish. Both publishing controls default to off.

## Adapt a fork first

The release automation is intentionally bound to the original project. It will reject another repository until you adapt its identity checks. Do not remove those checks just to bypass a failure.

Review these places together:

- `package.json`, `package-lock.json`, `bun.lock`, `manifest.json` and `web/src/lib/package-info.ts` for package and version identity.
- `scripts/release-candidate.mjs` for `NAME`, `REPOSITORY`, expected tarball names, npm URLs and repository validation.
- `scripts/release-github.mjs` for repository identity, package validation and candidate filenames.
- `scripts/release-oidc.mjs`, `scripts/release-check-auth.mjs` and `scripts/release-publish.mjs` for the trusted workflow, scoped registry endpoint and tarball name.
- `scripts/release-finalize.mjs` for expected candidate filenames. It imports package/repository identity from the candidate script.
- The release tests for their expected identities and artifact names.
- `.github/workflows/release-stage.yml` and `release-finalize.yml` for branch, runtime and publishing assumptions.

Choose your own npm scope, configure publishing permission for that package and repository, and keep the artifact checks consistent. Consult the current [npm trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/) for account setup.

This guide does not configure a publisher or grant publishing permissions.

## Stage workflow

Run **Stage npm release** (`release-stage.yml`) from `main`. Provide the stable version committed in `package.json`. The two switches select exactly one mode.

| check_auth | stage | Result |
| --- | --- | --- |
| false | false | Rehearse the build and installation. Skip OIDC and publication. |
| true | false | Check the GitHub-to-npm OIDC exchange only. Skip packaging and publishing. |
| false | true | Publish the audited npm tarball and automatically finalize the GitHub release. |
| true | true | Reject the request before requesting an identity or building a package. |

Configure the npm trusted publisher for the exact repository and `release-stage.yml`, with direct `npm publish` allowed. These jobs use no GitHub environment. Do not add an npm access token or run an interactive login.

The isolated authentication job requests a GitHub identity for `npm:registry.npmjs.org`. It exchanges that identity with npm for the scoped package, checks for a nonempty temporary credential and discards it in memory. It never runs npm or saves credentials as outputs. The exchange is package-specific and ignores the supplied version. A successful check proves authentication only. Registry write permission, provenance and publication still require a real authorized run.

Both rehearsal and publication require the exact source commit to have passed push CI on `main` and the version to be unpublished. Each run builds one candidate, binds its hashes to the commit, run ID and attempt, then tests those bytes on Linux, Windows and macOS with Node 24 and Bun 1.4.2. A separate npm-only installation on Linux checks the supported Node 22 minimum. Review the rehearsal before authorizing publication. A separate publication run builds and tests its own candidate.

Only the publishing job passes a masked GitHub identity to npm via `NPM_ID_TOKEN` for that process. npm exchanges it and signs provenance on public repositories. If authentication fails, check the publisher repository, workflow filename, environment and allowed actions before retrying.

## Automatic verification and recovery

**Finalize npm release** (`release-finalize.yml`) listens for completion of the stage workflow on `main`. Its read-only origin job checks the repository, event, workflow, SHA, attempt and stage job through the GitHub API. A skipped stage ends the automatic flow without emitting artifact outputs. A successful publishing job must also pass the ancestry check.

The verifier downloads the original candidate, checks npm package identity, version and SHA-512 integrity, compares the downloaded bytes with the manifest and tests the same package again. Only then can a separate job write to GitHub. It rechecks the candidate SHA-256 and registry, requires the expected `latest` before writing, and verifies the release tag and asset digests. It never republishes to npm.

If npm succeeded but finalization failed, inspect the registry and the failed check. Run **Finalize npm release** manually on `main` with the original successful publishing run's `source_run_id` to resume. Rehearsals and authentication checks cannot authorize recovery. Artifacts expire after 30 days. If an artifact is unavailable, recover the original bytes and manifest before continuing.

## CI and retries

The CI workflow uses the same path filters for pull requests and pushes to `main`. Editorial Markdown outside the package in `docs/`, the website README and `SECURITY.md` skip CI. Changes to the project README, privacy policy, roadmap or either quickstart run a file check in the Linux detector without installing dependencies. It checks that required documents are regular, nonempty files listed in `package.json`. The tool catalog (`docs/tools.md`) also runs documentation and version checks. A manual CI run checks everything.

One Linux job classifies the complete diff, including both sides of renames. Unrecognized files or an unreadable diff select all checks.

| Change | Checks |
| --- | --- |
| MCP source, build output, tests, scripts or skills | Node 24 on Linux, Windows and macOS, plus one full Bun suite on Linux |
| Website or design inputs, including `web/src/lib/site.ts` | Web only |
| Website installer | Node on all three systems and Web |
| Changelog or website release data | Web and release metadata checks |
| Shared package versions (including `web/src/lib/package-info.ts`), dependencies, catalog source or workflows | All checks |

Mixed changes combine the applicable checks. The full Node suite already includes the documentation and metadata checks. Spanish locale reruns cover the localization tests only. Windows retains isolated CLI, APPDATA and MCP shutdown checks.

The release preflight requires successful jobs for all three Node platforms and Bun from the exact `main` push and attempt. A skipped job, a web-only commit or a manual CI run cannot authorize a release. Include the version changes in the release commit.

The release scripts handle three temporary failures within the same workflow attempt. Logs show each retry. The scheduled waits below exclude time spent on requests.

| Failure | Automatic recovery | Limit |
| --- | --- | --- |
| Windows npm installation reaches 180 seconds | Confirm process termination, revalidate the original candidate and install in a fresh prefix with a new profile and cache. | One more installation, also limited to 180 seconds. |
| npm returns `E404` for the exact version or HTTP 404 for the tarball | Read fresh metadata, check identity, URL and integrity, then verify the downloaded bytes. | Ten retries per verification, with four minutes of total scheduled waits shared across both reads. |
| GitHub acknowledges draft creation but the release list omits the draft | Read the authenticated listing again, then verify the unique release by ID, tag and target SHA. | Six retries with one minute of total scheduled waits. |

The scripts never retry `npm publish` or GitHub writes. Access failures, ambiguous results, a wrong target, mismatched hashes or unconfirmed process termination stop the run. A failed CLI or MCP check also stops the run.

If installation still fails before publication, inspect the logs and confirm the stage job was skipped. For a new workflow attempt, rerun all jobs so the artifact is rebuilt and bound to the new attempt. If npm publication is uncertain, check the exact version in the registry before taking any action. Once npm has accepted the version, use only the finalization recovery procedure above.

## Website deployment

Website deployment is separate from npm publication. Adapt `web/wrangler.jsonc`, the domain in `web/src/lib/site.ts`, the package identity in `web/src/lib/package-info.ts`, public metadata and installer URLs for your fork. Use your own Cloudflare account and credentials.

The release workflows do not deploy the website, make the repository public, or remove private Git history or older release assets.

See the [release checklist](release-checklist.md) and [website guide](../web/README.md).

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

## English release notes

`CHANGELOG.md` is the reviewed source for the package, website and GitHub. The release PR includes the new section and the generated `web/src/data/releases.json`. Prepare the notes before building the candidate. Keep the publication and website deployment decisions separate.

### Prepare a release PR

1. Commit the product changes and update the release version in the [checklist](release-checklist.md). Use a checkout with the previous release in its Git history.
2. Run `npm run notes:prepare` from the repository root. For a new stable version, the script resolves the previous changelog version's tag locally or reads its reference from `origin`. It compares the tagged commit to `HEAD`. Uncommitted product changes are excluded.
3. Review the new English section against the actual changes. Check the planned UTC publication date, which defaults to the day of preparation. Check technical terms, limits, compatibility and any action users must take. Correct the Markdown if needed.
4. Run `npm run notes:sync` after edits and `npm run notes:check` to verify the result. Commit both files with the release PR. Repeating preparation for the same version reuses the reviewed text. It cannot silently replace an existing section.

The drafting step runs [Codex CLI](https://developers.openai.com/codex/noninteractive/) with saved sign-in, a temporary directory, a read-only sandbox and a JSON schema. It uses the account's model quota. The prompt includes first-parent commit subjects and the net committed changes to `src/`, `scripts/`, `README.md`, `docs/tools.md` and `web/src/` except the generated summaries. Use this only for material approved for model processing. A credential pattern check and a 320,000-byte input limit protect the drafting step. Review the diff for sensitive material before sending it. No model or model credential is required in CI or during publication.

For a draft prepared in an existing session, a large change or an offline review, pipe a reviewed JSON object into the same command. This path skips Git lookups and Codex.

```sh
npm run notes:prepare -- --stdin < /path/to/reviewed-notes.json
```

```json
{
  "title": "More accurate comparisons",
  "changes": ["Reports distinguish missing observations from zero."],
  "sections": [
    { "heading": "Fixes", "items": ["Keep partial results when a later page fails."] }
  ]
}
```

Use a plain-text title of up to 100 characters and one to five single-line highlights of up to 280 characters each. Extra sections can be empty as a group (`"sections": []`). Available headings are New features, Improvements, Fixes, Security, Compatibility, Documentation and Distribution. The script supplies the version and date.

### How the outputs stay in sync

- Each `## x.y.z` heading in the Markdown starts a release. The next block is `**Title** · YYYY-MM-DD`, followed by a short bullet list and optional detailed sections starting at heading level three. Separate blocks with blank lines. Use English for all user-facing text.
- Website builds regenerate the title, date and highlights from the Markdown. CI compares the complete committed JSON with the expected output, including order and text. The two npm-only versions, 0.1.0 and 1.0.0, have no GitHub link.
- Candidate preparation checks the changelog inside the tarball before publication. GitHub finalization reads that verified tarball, selects only the matching version, links to the exact source commit and retains the SHA-256. This also works when `main` has advanced.
- If an unpublished draft differs from the expected body, finalization stops. Compare it with the changelog in the original candidate before resuming. Verified public releases retain their existing notes. A retry never regenerates text with a model.
- If the CLI links to a new consent notice, publish the approved notice and related privacy information first. Keep the current public version, install commands and release history on the site until the package is available. Verify the English and Spanish links from a fresh browser as described in the [1.4.0 checklist](release-checklist.md#140-rehearsal).
- Before deploying the website with the new release notes, check the date against npm and confirm the GitHub release is public. If publication moved to another day, correct the date in the root changelog and run `npm run notes:sync`. Never rebuild published bytes.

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

## Official MCP Registry

The npm and GitHub workflows do not publish the [official MCP listing](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.sonnivasquez%2Fgsc-mcp/versions/latest). Track the Registry separately in the same release.

1. Check out the exact release commit. Review `server.json`, its description, settings, transport, website and npm identifier. Both versions must match the release and the name must match the published npm `mcpName`. Verify npm integrity first.
2. Run `node scripts/check-mcp-registry.mjs`. If it succeeds, record the result and skip publication. On a mismatch inspect both latest and the [exact version](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.sonnivasquez%2Fgsc-mcp/versions/1.4.0) (substitute the release version). A timeout or stale latest response does not prove the version is missing.
3. Only after confirming the version is absent and publication is authorized, follow the [official instructions](https://modelcontextprotocol.io/registry/quickstart). From the release root authenticate as the GitHub namespace owner with `mcp-publisher login github` and run `mcp-publisher publish`. Keep credentials outside the repository and logs.
4. Repeat the read-only check until the exact version and latest are both active and current. Record the public URLs and UTC time. Recheck after 24 hours and seven days. If already present, investigate propagation or [immutable versions](https://modelcontextprotocol.io/registry/versioning). Do not republish npm to fix a directory lag.

## Website deployment

Website deployment is separate from npm publication. Adapt `web/wrangler.jsonc`, the domain in `web/src/lib/site.ts`, the package identity in `web/src/lib/package-info.ts`, public metadata and installer URLs for your fork. Use your own Cloudflare account and credentials.

The release workflows do not deploy the website, make the repository public, or remove private Git history or older release assets.

See the [release checklist](release-checklist.md) and [website guide](../web/README.md).

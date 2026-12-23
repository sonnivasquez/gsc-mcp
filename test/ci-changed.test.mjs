import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { REQUIRED } from '../scripts/release-candidate.mjs';
import { classify, parseNameStatus, describeEvent, main } from '../scripts/ci-changed.mjs';

const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replace(/\r/g, '');
const none = { mcp_changed: false, bun_changed: false, web_changed: false, contracts_only: false, package_docs: false };
const web = { ...none, web_changed: true };
const core = { ...none, mcp_changed: true, bun_changed: true };
const all = { ...core, web_changed: true };

test('telemetry runs isolated D1 checks on Linux without requiring a web build', () => {
  assert.deepEqual(classify(['telemetry/src/worker.ts']), { ...none, mcp_changed: true });
  assert.deepEqual(classify(['telemetry/wrangler.jsonc', 'src/telemetry/contract.ts']), core);
  assert.match(ci, /if: runner.os == 'Linux'\s+working-directory: telemetry/);
});

test('the PR and main path filters exclude only editorial documentation', () => {
  assert.match(ci, /pull_request:\n    paths: &ci-paths/);
  assert.match(ci, /push:\n    branches: \[main\]\n    paths: \*ci-paths/);
  const filters = ci.split('paths: &ci-paths\n')[1].split('  push:')[0];
  assert.deepEqual([...filters.matchAll(/- '([^']+)'/g)].map(m => m[1]), [
    '**', '!SECURITY.md', '!web/README.md', '!docs/**/*.md',
    'docs/tools.md', 'docs/quickstart.md', 'docs/quickstart.es.md',
  ]);
  for (const file of ['SECURITY.md', 'web/README.md', 'docs/release-checklist.md', 'docs/sub/guide.md']) {
    assert.deepEqual(classify([file]), none, file);
    assert.deepEqual(classify([file, 'web/src/routes/index.tsx']), web);
    assert.deepEqual(classify([file, 'src/server.ts']), core);
  }
});

test('required package documents select a dependency-free check, including removals and renames', () => {
  assert.match(ci, /if: steps\.detect\.outputs\.package_docs == 'true'\n +run: node --test test\/package-documents\.test\.mjs/);
  const docs = ['README.md', 'PRIVACY.md', 'ROADMAP.md', 'docs/quickstart.md', 'docs/quickstart.es.md'];
  for (const file of docs) {
    const lightweight = { ...none, package_docs: true };
    assert.deepEqual(classify([file]), lightweight, file);
    assert.deepEqual(classify(parseNameStatus(`D\0${file}\0`)), lightweight, file);
    assert.deepEqual(classify(parseNameStatus(`R100\0${file}\0docs/renamed.md\0`)), lightweight, file);
    assert.deepEqual(classify([file, 'web/src/lib/site.ts']), { ...web, package_docs: true });
    assert.deepEqual(classify([file, 'src/server.ts']), core);
    assert.deepEqual(classify([file, 'docs/tools.md']), { ...none, contracts_only: true });
    assert.deepEqual(classify(['CHANGELOG.md', file]), { ...web, contracts_only: true });
  }
  for (const file of REQUIRED.filter(name => name.endsWith('.md'))) {
    const result = classify([file]);
    assert.ok(result.package_docs || result.mcp_changed || result.contracts_only, file);
    if (file.startsWith('docs/')) assert.ok(ci.includes(`- '${file}'`), file);
  }
});

test('website-only metadata stays separate from shared package identity', () => {
  assert.deepEqual(classify(['web/src/lib/site.ts']), web);
  assert.deepEqual(classify(['web/src/lib/site.ts', 'web/src/components/site-header.tsx']), web);
  assert.deepEqual(classify(['web/src/lib/package-info.ts']), all);
  assert.deepEqual(classify(['web/src/lib/site.ts', 'web/src/lib/package-info.ts']), all);
  assert.deepEqual(classify(['web/src/lib/site.ts', 'package.json']), all);
});

test('web and design edits skip all runtime suites', () => {
  for (const file of ['web/src/routes/index.tsx', 'web/vite.config.ts', 'web/wrangler.jsonc',
    'DESIGN.md', '.impeccable/design.json', 'web/src/styles/tokens.css', 'web/scripts/sync-design-tokens.mjs']) {
    assert.deepEqual(classify([file]), web, file);
  }
});

test('catalog docs and release notes keep focused checks without duplicating the full suite', () => {
  assert.deepEqual(classify(['docs/tools.md']), { ...none, contracts_only: true });
  for (const file of ['CHANGELOG.md', 'web/src/data/releases.json']) {
    assert.deepEqual(classify([file]), { ...web, contracts_only: true });
    assert.deepEqual(classify([file, 'src/cli.ts']), all);
  }
  assert.deepEqual(classify(['docs/tools.md', 'src/cli.ts']), core);
});

test('installation script exercises Node and web, with Bun only for a mixed core diff', () => {
  assert.deepEqual(classify(['web/public/install.sh']), { ...web, mcp_changed: true });
  for (const files of [['web/public/install.sh', 'src/index.ts'], ['src/index.ts', 'web/public/install.sh']]) {
    assert.deepEqual(classify(files), all);
  }
});

test('core changes include Node and Bun, shared inputs also check the site', () => {
  for (const file of ['src/server.ts', 'dist/index.js', 'test/cli.test.mjs', 'scripts/test-mcp.sh',
    'skills/google-search-console-mcp/SKILL.md', 'fixtures/pagination.json', 'tsconfig.json']) {
    assert.deepEqual(classify([file]), core, file);
  }
  for (const file of ['package.json', 'package-lock.json', 'src/version.ts', 'manifest.json',
    'web/src/lib/package-info.ts', '.github/workflows/ci.yml', 'scripts/ci-changed.mjs',
    'test/ci-changed.test.mjs', 'src/gsc/catalog.ts']) {
    assert.deepEqual(classify([file]), all, file);
  }
});

test('PR and push diffs include both sides of renames even when the new path is editorial', async () => {
  const before = 'a'.repeat(40);
  const after = 'b'.repeat(40);
  for (const event of ['pull_request', 'push']) {
    let output;
    await main([], {
      env: { GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: 'event.json' },
      readEvent: () => ({ before, after, pull_request: { base: { sha: before }, head: { sha: after } } }),
      exec: args => args[0] === 'merge-base' ? before : 'R091\0src/old.ts\0docs/new.md\0M\0web/src/index.ts\0',
      emit: values => { output = values; },
    });
    assert.deepEqual(output, all);
  }
});

test('unknown paths are conservative both', () => {
  assert.deepEqual(classify(['newdir/file.txt']), all);
});

test('mixed and empty inputs are conservative', () => {
  assert.deepEqual(classify(['src/server.ts', 'web/src/routes/index.tsx']), all);
  assert.deepEqual(classify([]), all);
});

test('name-status parses renames as old and new, deletions included', () => {
  const raw = 'M\0src/server.ts\0R100\0web/src/old.tsx\0web/src/new.tsx\0D\0docs/old.md\0';
  assert.deepEqual(parseNameStatus(raw), ['src/server.ts', 'web/src/old.tsx', 'web/src/new.tsx', 'docs/old.md']);
});

test('name-status rejects malformed input', () => {
  assert.throws(() => parseNameStatus('M src/server.ts\n'));
  assert.throws(() => parseNameStatus('M\0'));
  assert.throws(() => parseNameStatus('R100\0only-old\0'));
  assert.throws(() => parseNameStatus('??\0file\0'));
});

test('pull request uses event base and head, never GITHUB_SHA', () => {
  const spec = describeEvent('pull_request', { pull_request: { base: { sha: 'a'.repeat(40) }, head: { sha: 'b'.repeat(40) } } });
  assert.equal(spec.kind, 'pull_request');
  assert.equal(spec.base, 'a'.repeat(40));
  assert.equal(spec.head, 'b'.repeat(40));
});

test('push uses exact before and after range', () => {
  const spec = describeEvent('push', { before: 'a'.repeat(40), after: 'b'.repeat(40) });
  assert.equal(spec.kind, 'push');
  assert.equal(spec.before, 'a'.repeat(40));
  assert.equal(spec.after, 'b'.repeat(40));
});

test('first push, missing, zero and unknown events fall back conservative', () => {
  assert.equal(describeEvent('push', { before: '0'.repeat(40), after: 'b'.repeat(40) }).kind, 'conservative');
  assert.equal(describeEvent('push', { after: 'b'.repeat(40) }).kind, 'conservative');
  assert.equal(describeEvent('push', {}).kind, 'conservative');
  assert.equal(describeEvent('schedule', {}).kind, 'conservative');
  assert.equal(describeEvent('pull_request', {}).kind, 'conservative');
});

test('unknown root files route to both, not mcp only', () => {
  assert.deepEqual(classify(['new-shared.config.json']), all);
  assert.deepEqual(classify(['some-unknown-root.json']), all);
  assert.deepEqual(classify(['Dockerfile']), all);
});

test('known root mcp build files route to mcp only', () => {
  for (const file of ['bun.lock', 'tsconfig.json', 'compatibility-manifest.json', '.mcpbignore', 'server.json']) {
    assert.deepEqual(classify([file]), core, file);
  }
});

test('name-status requires NUL termination for nonempty output', () => {
  assert.throws(() => parseNameStatus('M\0src/server.ts'));
  assert.throws(() => parseNameStatus('M\0src/server.ts\0R100\0a\0b'));
});

test('name-status rejects scores on statuses without scores', () => {
  assert.throws(() => parseNameStatus('A999\0src/server.ts\0'));
  assert.throws(() => parseNameStatus('D050\0docs/old.md\0'));
  assert.throws(() => parseNameStatus('T10\0src/server.ts\0'));
});

test('name-status rejects out-of-range similarity scores', () => {
  assert.throws(() => parseNameStatus('R101\0a\0b\0'));
  assert.throws(() => parseNameStatus('R999\0a\0b\0'));
  assert.throws(() => parseNameStatus('C101\0a\0b\0'));
  assert.throws(() => parseNameStatus('M101\0src/server.ts\0'));
});

test('name-status accepts scored M rewrite output', () => {
  assert.deepEqual(parseNameStatus('M90\0src/server.ts\0'), ['src/server.ts']);
  assert.deepEqual(parseNameStatus('M100\0src/server.ts\0'), ['src/server.ts']);
  assert.deepEqual(parseNameStatus('M\0src/server.ts\0'), ['src/server.ts']);
});

test('name-status preserves renames, deletions and unusual names', () => {
  const raw = 'R100\0old name with spaces\0new name with spaces\0D\0docs/gone.md\0M\0unicode-\u00f1e-\u65e5\u672c\u8a9e.md\0A\0dir/with newline\nfile.txt\0';
  assert.deepEqual(parseNameStatus(raw), [
    'old name with spaces',
    'new name with spaces',
    'docs/gone.md',
    'unicode-\u00f1e-\u65e5\u672c\u8a9e.md',
    'dir/with newline\nfile.txt',
  ]);
});

test('main falls back conservative on truncated and malformed diff', async () => {
  const base = 'a'.repeat(40);
  const head = 'b'.repeat(40);
  for (const bad of ['M\0src/server.ts', 'A999\0src/server.ts\0']) {
    let emitted;
    const result = await main([], {
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: 'event.json' },
      readEvent: () => ({ pull_request: { base: { sha: base }, head: { sha: head } } }),
      exec: (args) => (args[0] === 'merge-base' ? `${base}\n` : bad),
      emit: (values) => { emitted = values; },
    });
    assert.deepEqual(result, all, bad);
    assert.deepEqual(emitted, all, bad);
  }
});

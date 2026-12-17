import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { main, validateCiJobs, REPOSITORY, WORKFLOWS } from '../scripts/release-github.mjs';

const sha = 'a'.repeat(40);
const pkg = { name: '@sonnivasquez/gsc-mcp', version: '1.2.3' };
const env = { GITHUB_REPOSITORY: REPOSITORY, GITHUB_REF: 'refs/heads/main', GITHUB_SHA: sha };
const repo = { full_name: REPOSITORY };

const push = (changes = {}) => ({ id: 100, run_attempt: 2, workflow_id: 10, repository: repo,
  head_repository: repo, head_branch: 'main', head_sha: sha, path: WORKFLOWS[0],
  event: 'push', status: 'completed', conclusion: 'success', ...changes });

const names = ['Node 24 (ubuntu-latest)', 'Node 24 (windows-latest)', 'Node 24 (macos-latest)', 'Bun'];
const jobs = names.map(name => ({ name, run_id: 100, run_attempt: 2, head_sha: sha,
  status: 'completed', conclusion: 'success' }));
const validate = rows => validateCiJobs(rows, '100', '2', sha, WORKFLOWS[0]);

test('CI requires the three Node 24 platforms and one Bun job, ignoring unrelated jobs', () => {
  assert.deepEqual(WORKFLOWS, ['.github/workflows/ci.yml']);
  assert.deepEqual(validate([...jobs, { name: 'Web', conclusion: 'skipped' }]), jobs);
  assert.ok(validate(jobs.map(({ head_sha, run_attempt, ...job }) => job)));
  assert.throws(() => validate([]));
  assert.throws(() => validateCiJobs(jobs, '100', '2', sha, '.github/workflows/windows-cli-startup.yml'));
});

test('release preflight names match the CI matrix and Bun runs once outside it', () => {
  const read = name => readFileSync(new URL('../.github/workflows/' + name, import.meta.url), 'utf8').replace(/\r/g, '');
  const ci = read('ci.yml');
  const node = ci.split('\n  node:\n')[1].split('\n  bun:\n')[0];
  const os = node.match(/os: \[(.+)\]/)[1].split(', ');
  const template = node.match(/name: (.+)/)[1];
  const platformJobs = os.map(label => template.replace('${{ matrix.os }}', label));
  const bun = ci.split('\n  bun:\n')[1].split('\n  web:\n')[0];
  assert.deepEqual([...platformJobs, bun.match(/name: (.+)/)[1]], names);
  assert.match(node, /node-version: 24\b/);
  assert.match(node, /--verify-node\b/);
  assert.doesNotMatch(node, /setup-bun|bun (test|run)/);
  assert.doesNotMatch(bun, /matrix:/);
  assert.match(bun, /runs-on: ubuntu-latest/);
  assert.equal(ci.match(/run: bun (?:run test|test)\b/g)?.length, 1);
  const install = read('release-stage.yml').split('\n  install:\n')[1].split('\n  stage:\n')[0];
  assert.deepEqual(install.match(/os: \[(.+)\]/)[1].split(', '), os);
  assert.match(install, /node: \['24'\]/);
  assert.match(install, /if: matrix.node == '22'\n +run: .* --node22-smoke/);
  assert.match(install, /if: matrix.node == '24'\n +run: node scripts\/release-install.mjs "\$RUNNER_TEMP\/candidate"/);
});

for (const job of jobs) {
  test(`CI refuses missing, ambiguous or stale proof for ${job.name}`, () => {
    const others = jobs.filter(row => row !== job);
    assert.throws(() => validate(others));
    assert.throws(() => validate([...jobs, job]));
    for (const change of [
      { run_id: 101 }, { run_attempt: 1 }, { head_sha: 'b'.repeat(40) },
      { conclusion: 'skipped' }, { conclusion: 'failure' }, { conclusion: 'cancelled' },
      { status: 'queued', conclusion: null }, { status: 'in_progress', conclusion: null },
    ]) {
      assert.throws(() => validate([...others, { ...job, ...change }]));
    }
  });
}

function preflightFixture(options = {}) {
  const emitted = [];
  let detailCalls = 0;
  const deps = { env, readPackage: () => pkg, npmCommand: () => ({ command: 'node', args: ['npm-cli.js'] }),
    emit: value => emitted.push(value),
    run: (command, args) => {
      if (command === 'git') {
        if (args[0] === 'rev-parse') return sha;
        return '';
      }
      if (command === 'node') return JSON.stringify(['1.2.2']);
      const endpoint = args.at(-1);
      if (endpoint.includes('/compare/')) {
        return JSON.stringify({ status: 'ahead', merge_base_commit: { sha } });
      }
      if (endpoint.includes('/jobs?')) {
        const pages = options.jobPages ?? [{ jobs: options.jobs ?? [] }];
        return JSON.stringify(pages);
      }
      if (endpoint.includes('/workflows/') && !endpoint.includes('/runs?')) {
        return JSON.stringify({ id: 10, path: WORKFLOWS[0] });
      }
      if (args.includes('--paginate')) {
        return JSON.stringify([{ workflow_runs: [push()] }]);
      }
      detailCalls += 1;
      const isFinal = detailCalls % 2 === 0;
      if (isFinal && options.final !== undefined) {
        if (options.final instanceof Error) throw options.final;
        return JSON.stringify(options.final);
      }
      if (options.detail !== undefined && !isFinal) return JSON.stringify(options.detail);
      if (options.detail !== undefined && isFinal && options.final === undefined) return JSON.stringify(options.detail);
      return JSON.stringify(push());
    } };
  return { emitted, deps };
}

test('preflight accepts complete exact proof across pagination', async () => {
  const f = preflightFixture({ jobPages: [{ jobs: jobs.slice(0, 1) }, { jobs: jobs.slice(1) }] });
  await main(['preflight', '1.2.3'], f.deps);
  assert.equal(f.emitted.length, 1);
});

test('preflight accepts complete exact proof', async () => {
  const f = preflightFixture({ jobs });
  await main(['preflight', '1.2.3'], f.deps);
  assert.equal(f.emitted.length, 1);
});

test('preflight rejects skipped jobs without emitting', async () => {
  const f = preflightFixture({ jobs: jobs.map(job => job.name === 'Bun' ? { ...job, conclusion: 'skipped' } : job) });
  await assert.rejects(main(['preflight', '1.2.3'], f.deps));
  assert.equal(f.emitted.length, 0);
});

test('preflight rejects failed jobs without emitting', async () => {
  const f = preflightFixture({ jobs: [...jobs.slice(0, 2), { ...jobs[2], conclusion: 'failure' }, jobs[3]] });
  await assert.rejects(main(['preflight', '1.2.3'], f.deps));
  assert.equal(f.emitted.length, 0);
});

test('preflight rejects missing jobs without emitting', async () => {
  const f = preflightFixture({ jobs: jobs.slice(0, 3) });
  await assert.rejects(main(['preflight', '1.2.3'], f.deps));
  assert.equal(f.emitted.length, 0);
});

test('preflight rejects rerun race where final attempt changed', async () => {
  const f = preflightFixture({ jobs, final: push({ id: 100, path: WORKFLOWS[0], run_attempt: 3, status: 'queued', conclusion: null }) });
  await assert.rejects(main(['preflight', '1.2.3'], f.deps));
  assert.equal(f.emitted.length, 0);
});

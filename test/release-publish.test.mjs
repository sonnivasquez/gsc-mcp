import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { publish } from '../scripts/release-publish.mjs';

const env = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_WORKFLOW_REF: 'sonnivasquez/gsc-mcp/.github/workflows/release-stage.yml@refs/heads/main',
  RUNNER_TEMP: '/runner temp',
  CANDIDATE_FILE: 'sonnivasquez-gsc-mcp-1.3.1.tgz',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://pod.actions.githubusercontent.com/token?run=123',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-secret',
};
const token = 'test.identity.signature';
const identity = async () => ({ ok: true, json: async () => ({ value: token }) });

test('publish requests the npm audience and passes the masked identity only to the audited publish process', async () => {
  let masked, calls = 0;
  await publish(env, async (url, options) => {
    assert.equal(url.searchParams.get('audience'), 'npm:registry.npmjs.org');
    assert.equal(url.searchParams.get('run'), '123');
    assert.equal(options.headers.Authorization, 'Bearer request-secret');
    assert.equal(options.redirect, 'error');
    return identity();
  }, (command, args, options) => {
    calls++;
    assert.equal(masked, token);
    assert.equal(command, 'npm');
    assert.deepEqual(args, ['publish', path.join(env.RUNNER_TEMP, 'candidate', env.CANDIDATE_FILE),
      '--ignore-scripts', '--access', 'public', '--tag', 'latest', '--registry=https://registry.npmjs.org/']);
    assert.equal(options.env.NPM_ID_TOKEN, token);
    return { status: 0 };
  }, value => { masked = value; });
  assert.equal(calls, 1);
  assert.equal(env.NPM_ID_TOKEN, undefined);
});

test('publish fails closed before npm on invalid context or unavailable identity', async () => {
  const stop = () => assert.fail('unexpected publish');
  for (const overrides of [{ GITHUB_WORKFLOW_REF: 'other' }, { CANDIDATE_FILE: '../x.tgz' },
    { ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' }, { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.com/' }]) {
    await assert.rejects(publish({ ...env, ...overrides }, identity, stop, stop), /Invalid publishing|GitHub OIDC/);
  }
  for (const request of [async () => ({ ok: false }), async () => { throw new Error('request-secret'); },
    async () => ({ ok: true, json: async () => ({ value: 'bad\\nidentity' }) })]) {
    await assert.rejects(publish(env, request, stop, stop), /^Error: GitHub OIDC identity request failed before npm publish$/);
  }
});

test('npm authorization failure is distinct from identity failure and never retries or prints external output', async () => {
  let calls = 0;
  await assert.rejects(publish(env, identity, () => {
    calls++;
    return { status: 1, stderr: 'npm error code ENEEDAUTH\n' + token };
  }, () => {}), error => error.message.includes('npm ENEEDAUTH') && !error.message.includes(token));
  assert.equal(calls, 1);
});

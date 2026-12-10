import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPOSITORY } from './release-github.mjs';

const workflow = `${REPOSITORY}/.github/workflows/release-stage.yml@refs/heads/`;
const exchangeUrl = 'https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/@sonnivasquez%2fgsc-mcp';

async function githubIdentity(env, request) {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: bearer } = env;
  if (!url || !bearer) throw new Error('GitHub OIDC unavailable. Check id-token: write');
  let token;
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.actions.githubusercontent.com')) throw new Error();
    endpoint.searchParams.set('audience', 'npm:registry.npmjs.org');
    const response = await request(endpoint, {
      headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error();
    token = (await response.json()).value;
    if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error();
  } catch {
    throw new Error('GitHub OIDC identity request failed before npm publish');
  }
  return token;
}

export async function checkAuth(env, request = fetch) {
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || !env.GITHUB_WORKFLOW_REF?.startsWith(workflow)) {
    throw new Error('Invalid authentication workflow');
  }
  const identity = await githubIdentity(env, request);
  let response;
  try {
    response = await request(exchangeUrl, {
      method: 'POST', headers: { Authorization: `Bearer ${identity}`, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('npm OIDC exchange unreachable');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = String(body?.message ?? body?.error ?? '');
    const categories = ['environment', 'workflow', 'repository', 'audience', 'issuer', 'permission', 'not found', 'expired', 'signature', 'subject', 'trust'];
    const matched = categories.filter(key => reason.toLowerCase().includes(key));
    throw new Error(`npm OIDC exchange HTTP ${response.status} (${matched.join(', ') || 'unspecified'}). No publish attempted.`);
  }
  if (typeof body?.token !== 'string' || !body.token.trim()) throw new Error('Missing npm exchange token');
  console.log('npm OIDC exchange succeeded. No publish attempted.');
}

// npm treats a missing OIDC identity as optional and can fall back to local
// credentials. Require the GitHub identity explicitly in the publishing job.
export async function publish(
  env, request = fetch, run = spawnSync, mask = value => console.log(`::add-mask::${value}`),
) {
  const file = env.CANDIDATE_FILE;
  if (env.GITHUB_WORKFLOW_REF !== workflow + 'main' ||
      env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || !env.RUNNER_TEMP ||
      !/^sonnivasquez-gsc-mcp-\d+\.\d+\.\d+\.tgz$/.test(file ?? '')) {
    throw new Error('Invalid publishing workflow or candidate');
  }
  const token = await githubIdentity(env, request);
  mask(token);
  const result = run('npm', ['publish', path.join(env.RUNNER_TEMP, 'candidate', file),
    '--ignore-scripts', '--access', 'public', '--tag', 'latest', '--registry=https://registry.npmjs.org/'], {
    env: { ...env, NPM_ID_TOKEN: token }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    const code = /npm error code (ENEEDAUTH|E401|E403|E404)\b/.exec(result.stderr ?? '')?.[1];
    if (code) throw new Error(`npm ${code} after GitHub issued the identity. Check npm trusted publisher settings and package access.`);
    throw new Error('npm publish failed. Verify registry state before retrying.');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const action = process.argv[2] === '--check-auth' ? checkAuth : publish;
  action(process.env).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

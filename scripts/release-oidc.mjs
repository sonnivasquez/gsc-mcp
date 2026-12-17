import { REPOSITORY } from './release-github.mjs';

const workflow = `${REPOSITORY}/.github/workflows/release-stage.yml@refs/heads/main`;

export async function githubIdentity(env, request) {
  if (env.GITHUB_REPOSITORY !== REPOSITORY || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_WORKFLOW_REF !== workflow || env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
    throw new Error('Invalid publishing workflow context');
  }
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: bearer } = env;
  if (!url || !bearer) throw new Error('GitHub OIDC unavailable. Check id-token: write');
  let token;
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port ||
        !endpoint.hostname.endsWith('.actions.githubusercontent.com')) throw new Error();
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

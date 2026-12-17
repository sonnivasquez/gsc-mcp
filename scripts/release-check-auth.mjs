import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubIdentity } from './release-oidc.mjs';

// Match npm CLI's escaped package name. Never forward the identity on redirect.
const exchangeUrl = 'https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/@sonnivasquez%2fgsc-mcp';

export async function checkAuth(env, request = fetch) {
  if (env.GITHUB_JOB !== 'check-auth' || env.CHECK_AUTH !== 'true' || env.STAGE !== 'false') {
    throw new Error('Authentication requires check_auth=true and stage=false');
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
  // Never include server-supplied text or credentials in Actions logs.
  if (!response.ok) throw new Error(`npm OIDC exchange HTTP ${response.status}. No publish attempted.`);
  let body;
  try { body = await response.json(); } catch { throw new Error('Invalid npm exchange response'); }
  if (typeof body?.token !== 'string' || !body.token.trim()) throw new Error('Missing npm exchange token');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkAuth(process.env).then(() => {
    console.log('npm OIDC exchange succeeded. Credential discarded without publishing.');
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

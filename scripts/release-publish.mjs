import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubIdentity } from './release-oidc.mjs';

// npm treats a missing OIDC identity as optional and can fall back to local
// credentials. Require the GitHub identity explicitly in the publishing job.
export async function publish(
  env, request = fetch, run = spawnSync, mask = value => console.log(`::add-mask::${value}`),
) {
  const file = env.CANDIDATE_FILE;
  if (env.GITHUB_JOB !== 'stage' || env.STAGE !== 'true' || env.CHECK_AUTH !== 'false' ||
      !env.RUNNER_TEMP || !/^sonnivasquez-gsc-mcp-\d+\.\d+\.\d+\.tgz$/.test(file ?? '')) {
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
  publish(process.env).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

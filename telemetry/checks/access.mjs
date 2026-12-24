// Read-only, anonymous preflight. Never follow the sign-in URL or print its query.
import { pathToFileURL } from "node:url";

const hosts = ["telemetry.gscmcp.dev", "trial.gscmcp.dev"];

export async function checkAccess(issuer, request = fetch) {
  if (!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(issuer)) {
    throw Error("Set ACCESS_ISSUER to the expected HTTPS team origin");
  }
  return Promise.all(hosts.map(async host => {
    try {
      const response = await request(`https://${host}/dashboard`, {
        credentials:"omit", redirect:"manual", cache:"no-store", signal:AbortSignal.timeout(12_000),
      });
      await response.body?.cancel();
      const target = new URL(response.headers.get("location"));
      const paths = target.searchParams.getAll("redirect_url");
      const ok = response.status===302 && target.origin===issuer && !target.username && !target.password &&
        target.pathname==="/cdn-cgi/access/login/"+host && paths.length===1 && paths[0]==="/dashboard";
      return {host, status:response.status, ok};
    } catch {
      return {host, ok:false};
    }
  }));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const results = await checkAccess(process.env.ACCESS_ISSUER);
    console.log(JSON.stringify({checkedAt:new Date().toISOString(), anonymousRedirects:results}));
    if (results.some(result=>!result.ok)) process.exitCode=1;
  } catch {
    console.error("Set ACCESS_ISSUER to the expected HTTPS team origin.");
    process.exitCode=2;
  }
}

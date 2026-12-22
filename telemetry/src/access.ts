import { createRemoteJWKSet, jwtVerify } from "jose";

export type PanelAccess = {
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
  ACCESS_EMAIL: string;
};

let cached: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

// The Access edge policy and the Worker must independently agree on the owner.
// Never select a key server based on an unverified header or claim.
export async function isOwner(request: Request, env: PanelAccess) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  const issuer = env.ACCESS_ISSUER;
  if (!token || token.length > 16384 || !env.ACCESS_EMAIL ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
      !/^[a-f0-9]{64}$/.test(env.ACCESS_AUD)) return false;
  try {
    if (cached?.issuer !== issuer) {
      const keys = createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"), { timeoutDuration: 3000 });
      cached = { issuer, keys };
    }
    const { payload } = await jwtVerify(token, cached.keys, {
      issuer, audience: env.ACCESS_AUD, algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "email", "sub"],
    });
    return typeof payload.email === "string" &&
      payload.email.toLowerCase() === env.ACCESS_EMAIL.toLowerCase();
  } catch {
    return false;
  }
}

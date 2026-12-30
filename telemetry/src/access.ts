import { createRemoteJWKSet, jwtVerify } from "jose";

export type PanelAccess = Pick<Env, "ACCESS_ISSUER" | "ACCESS_AUD" | "ACCESS_EMAIL">;

let cached: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

// The Access edge policy and the Worker must independently agree on the owner.
// Never select a key server based on an unverified header or claim.
export async function ownerSession(request: Request, env: PanelAccess) {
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
      requiredClaims: ["exp", "iat", "email", "sub", "type"],
    });
    if (payload.type !== "app" || typeof payload.sub !== "string" || !payload.sub ||
        typeof payload.email !== "string" || payload.email.toLowerCase() !== env.ACCESS_EMAIL.toLowerCase())
      return false;
    // Correlate only the lifetime of this verified assertion. Do not retain
    // the JWT, a stable user ID, the identity nonce or the operator's email.
    const input = new TextEncoder().encode("gsc-mcp/panel-session/v1\0" + token);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
    return Array.from(digest.subarray(0, 16), x => x.toString(16).padStart(2, "0")).join("");
  } catch {
    return false;
  }
}

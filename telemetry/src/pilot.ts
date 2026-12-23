import type { PanelAccess } from "./access";
import type { Expiry } from "./expiry";
export { Expiry } from "./expiry";
import { handleSynthetic } from "./worker";

// Separate entrypoint and D1 binding. Only the synthetic smoke harness has
// this credential. Neither an installed MCP nor a dashboard visitor has it.
export default {
  async fetch(req, env) {
    const key = req.headers.get("X-GSC-Pilot") ?? "";
    const path = new URL(req.url).pathname;
    if (path === "/dashboard") return handleSynthetic(req, env);
    if (!/^[0-9a-f]{64}$/.test(env.PILOT_TOKEN) ||
        !/^[0-9a-f]{64}$/.test(key) ||
        !crypto.subtle.timingSafeEqual(new TextEncoder().encode(key), new TextEncoder().encode(env.PILOT_TOKEN))) {
      return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (path === "/_expiry" && !req.url.includes("?") && ["GET", "POST"].includes(req.method)) {
      const headers = { "Cache-Control": "private, no-store" };
      // Starting an existing timer is idempotent. Reacquire the stub once
      // after a transient disconnect. Never repeat an ingestion or deletion.
      for (let attempt = 0; ; attempt++) {
        try {
          const timer = env.EXPIRY.getByName("pilot");
          return Response.json(await timer.status(req.method === "POST"), { headers });
        } catch (error) {
          const transient = error instanceof Error && "retryable" in error && error.retryable === true;
          const busy = error instanceof Error && "overloaded" in error && error.overloaded === true;
          if (transient && !busy && attempt === 0) continue;
          return new Response(null, {
            status: 503, headers: { ...headers, "X-GSC-Pilot-Reason": busy ? "expiry-busy" : "expiry" },
          });
        }
      }
    }
    return handleSynthetic(req, env);
  },
} satisfies ExportedHandler<Env & PanelAccess & { PILOT_TOKEN: string; EXPIRY: DurableObjectNamespace<Expiry> }>;

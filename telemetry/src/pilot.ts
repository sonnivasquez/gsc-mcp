import { date, purge } from "./storage";
import { handleSynthetic } from "./worker";

// Separate entrypoint and D1 binding. Only the synthetic smoke harness has
// this credential. Neither an installed MCP nor a dashboard visitor has it.
export default {
  async fetch(req, env, ctx) {
    const key = req.headers.get("X-GSC-Pilot") ?? "";
    const path = new URL(req.url).pathname;
    if (path === "/dashboard" || !/^[0-9a-f]{64}$/.test(env.PILOT_TOKEN) ||
        !/^[0-9a-f]{64}$/.test(key) ||
        !crypto.subtle.timingSafeEqual(new TextEncoder().encode(key), new TextEncoder().encode(env.PILOT_TOKEN))) {
      return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    // Never derive a location from the tester's own network.
    // The free account has no spare cron slot. This is supplementary cleanup
    // for synthetic runs only. A production deployment needs scheduled expiry.
    ctx.waitUntil(purge(env.DB, date(Date.now())));
    return handleSynthetic(req, env);
  },
} satisfies ExportedHandler<Env & { PILOT_TOKEN: string }>;

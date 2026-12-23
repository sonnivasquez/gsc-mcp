import { cleanTrial } from "./volunteers";
import { handleTrial } from "./worker";

// Only this isolated deployment accepts the synthetic harness credential.
// Its private dashboard uses the owner's Access assertion instead.
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const empty = (status: number) => new Response(null, {
      status, headers: { "Cache-Control": "private, no-store" },
    });
    if (url.pathname !== "/dashboard") {
      const key = req.headers.get("X-GSC-Rehearsal") ?? "";
      const bytes = new TextEncoder();
      if (!/^[a-f0-9]{64}$/.test(env.REHEARSAL_KEY) || !/^[a-f0-9]{64}$/.test(key) ||
          !crypto.subtle.timingSafeEqual(bytes.encode(key), bytes.encode(env.REHEARSAL_KEY))) {
        return empty(403);
      }
      // Exercise the scheduled purge without waiting for the next UTC day.
      if (url.protocol === "https:" && url.pathname === "/_purge" && !req.url.includes("?") && req.method === "POST") {
        try { await cleanTrial(env); return empty(204); }
        catch { return empty(503); }
      }
    }
    return handleTrial(req, env, "rehearsal");
  },
  scheduled: (_controller, env) => cleanTrial(env),
} satisfies ExportedHandler<RehearsalEnv>;

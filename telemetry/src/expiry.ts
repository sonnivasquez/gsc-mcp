import { DurableObject } from "cloudflare:workers";
import { date, purge } from "./storage";

const DAY = 86_400_000;

// One alarm per database, with no identifiers or telemetry in object storage.
// A repeated alarm only deletes rows that have already expired.
export class Expiry extends DurableObject<{ DB: D1Database }> {
  async status(start: boolean) {
    const storage = this.ctx.storage;
    if (start && await storage.getAlarm() === null) {
      await storage.setAlarm(new Date().getTime() + 5000);
    }
    return {
      next: await storage.getAlarm(),
      completed: await storage.get<number>("completed") ?? null,
      failed: await storage.get<number>("failed") ?? null,
    };
  }

  async alarm() {
    const storage = this.ctx.storage;
    const now = new Date().getTime();
    // Persist tomorrow's wake-up before accessing D1, even if this run fails.
    await storage.setAlarm(now - now % DAY + DAY + 5 * 60_000);
    try {
      await purge(this.env.DB, date(now));
      await storage.put("completed", now);
    } catch {
      await storage.put("failed", now);
      await storage.setAlarm(new Date().getTime() + 15 * 60_000);
    }
  }
}

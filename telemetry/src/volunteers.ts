import { date, purge } from "./storage";
import { handleVolunteers } from "./worker";

export async function cleanTrial(env: VolunteerEnv) {
  const now = Date.now();
  await purge(env.DB, date(now));
  await env.DB.prepare("DELETE FROM trial_seats WHERE ends<=?").bind(Math.floor(now/1000)).run();
}

export default {
  fetch: handleVolunteers,
  scheduled: (_controller, env) => cleanTrial(env),
} satisfies ExportedHandler<VolunteerEnv>;

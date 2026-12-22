import { date, purge } from "./storage";
import { handleVolunteers } from "./worker";

export default {
  fetch: handleVolunteers,
  async scheduled(_controller, env) {
    await purge(env.DB, date(Date.now()));
    await env.DB.prepare("DELETE FROM trial_seats WHERE ends<=?").bind(Math.floor(Date.now()/1000)).run();
  },
} satisfies ExportedHandler<VolunteerEnv>;

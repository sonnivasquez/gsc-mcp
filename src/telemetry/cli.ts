import { deletionURL, telemetryReceiver } from "./policy.js";
import { terminalPromptAdapter, type PromptAdapter } from "../setup/flow.js";
import { resolveSetupLocale, translateSetup, type SetupLocale } from "../setup/i18n.js";
import type { CountsV1 } from "./contract.js";
import type { Receiver } from "./session.js";
import {
  NOTICE, deleteTelemetry, disableTelemetry, requestConsent, resetTelemetry, telemetryBlocked, telemetryStatus,
} from "./preferences.js";

function preview(locale: SetupLocale): void {
  console.log(translateSetup(locale, "telemetryDetails"));
  const example: CountsV1 = {
    schema: 1,
    installation_id: "0".repeat(64),
    counts: [
      { metric: "connected_day", period: "2026-12-18" },
      { metric: "active_client_week", period: "2026-W51", client: "other" },
      { metric: "active_version_week", period: "2026-W51", version: "1.4.0" },
    ],
  };
  console.log(JSON.stringify(example, null, 2));
}

export async function offerTelemetry(prompt: PromptAdapter, locale: SetupLocale, explicit = false): Promise<void> {
  if (!prompt.interactive || !process.stdout.isTTY) return;
  let asked = false;
  await requestConsent(explicit, locale, async () => {
    asked = true;
    console.log(translateSetup(locale, "telemetryScope"));
    console.log(translateSetup(locale, "telemetryNotice", { notice: NOTICE }));
    for (;;) {
      const answer = await prompt.text(translateSetup(locale, "telemetryChoice"), "");
      if (answer !== "3") return answer === "1";
      preview(locale);
    }
  });
  if (asked || explicit) await showStatus(locale);
}

async function showStatus(locale: SetupLocale): Promise<void> {
  const status = await telemetryStatus();
  console.log(translateSetup(locale, status.consent ? "telemetryOn" : "telemetryOff"));
  if (status.receipt) console.log(translateSetup(locale, "telemetryReceipt", status.receipt));
  if (status.blocked) console.log(translateSetup(locale, "telemetryBlocked"));
  if (status.pending) console.log(translateSetup(locale, "telemetryPending"));
}

// Deletion has its own route and never carries a batch or public ID.
export async function runTelemetry(args: string[], receiver: Receiver = telemetryReceiver): Promise<number> {
  const locale = resolveSetupLocale();
  const usage = "gsc telemetry status|preview|enable|disable|reset|delete";
  const [command] = args;
  if (args.length !== 1 || !["status", "preview", "enable", "disable", "reset", "delete"].includes(command)) {
    console.log(usage);
    return args.length === 1 && ["--help", "-h"].includes(command) ? 0 : 2;
  }
  try {
    if (command === "preview" || command === "status") {
      console.log(translateSetup(locale, "telemetryScope"));
      if (command === "preview") {
        console.log(translateSetup(locale, "telemetryNotice", { notice: NOTICE }));
        preview(locale);
      } else await showStatus(locale);
      return 0;
    }
    if (command === "disable") {
      await disableTelemetry();
      await showStatus(locale);
      return 0;
    }
    if (command === "delete") {
      const result = await deleteTelemetry(async ({ deletion_secret }) => {
        const response = await receiver(deletionURL, {
          method: "POST", headers: { "Content-Type": "application/json" },
          credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(1000), body: JSON.stringify({ deletion_secret }),
        });
        void response.body?.cancel().catch(() => {});
        return response.status === 204;
      });
      console.log(translateSetup(locale, "telemetryOff"));
      console.log(translateSetup(locale, result === "none" ? "telemetryNone" :
        result === "pending" ? "telemetryPending" : "telemetryDeleted"));
      return result === "pending" ? 1 : 0;
    }
    if (command === "enable" && telemetryBlocked()) {
      console.error(translateSetup(locale, "telemetryBlocked"));
      return 1;
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error(translateSetup(locale, "telemetryInteractive"));
      return 1;
    }
    const prompt = terminalPromptAdapter(false);
    try {
      if (command === "enable") await offerTelemetry(prompt, locale, true);
      else if (await prompt.text(translateSetup(locale, "telemetryReset"), "") === "reset") {
        await resetTelemetry();
        await showStatus(locale);
      } else console.log(translateSetup(locale, "telemetryCancelled"));
    } finally {
      prompt.close();
    }
    return 0;
  } catch {
    console.error(translateSetup(locale, "telemetryError"));
    return 1;
  }
}

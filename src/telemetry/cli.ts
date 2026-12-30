import { accessURL, deletionURL, telemetryReceiver } from "./policy.js";
import { invitation, privateBuild, trial } from "./invitation.js";
import { maxReportBytes, report } from "./rights.js";
import { terminalPromptAdapter, type PromptAdapter } from "../setup/flow.js";
import { resolveSetupLocale, translateSetup, type SetupLocale } from "../setup/i18n.js";
import { PUBLIC_NOTICE, type CountsV1, type CountsV2 } from "./contract.js";
import type { Receiver } from "./session.js";
import {
  NOTICE, accessKeys, deleteTelemetry, disableTelemetry, localReceipt, requestConsent, resetTelemetry, telemetryBlocked, telemetryStatus,
} from "./preferences.js";

function scope(locale: SetupLocale): void {
  if (!privateBuild) return console.log(translateSetup(locale, "telemetryScope"));
  if (trial) console.log(translateSetup(locale, "telemetryTrial", {
    start: new Date(trial.from).toISOString(), end: new Date(trial.until).toISOString(),
  }));
  if (!invitation()) console.log(translateSetup(locale, "telemetryTrialClosed"));
}

function preview(locale: SetupLocale): void {
  console.log(translateSetup(locale, "telemetryDetails", { host: new URL(deletionURL).hostname }));
  const example: CountsV1 | CountsV2 = {
    ...(privateBuild ? { schema: 1 as const } : {
      schema: 2 as const,
      consent: { notice: PUBLIC_NOTICE, language: locale, action: "opt_in", accepted_day: "2026-12-18" } as const,
    }),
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
    scope(locale);
    console.log(translateSetup(locale, "telemetryNotice", { notice: NOTICE }));
    for (;;) {
      const answer = await prompt.text(translateSetup(locale, "telemetryChoice"), "");
      if (answer !== "3") return answer === "1";
      preview(locale);
    }
  });
  if (explicit && !asked && privateBuild) scope(locale);
  if (asked || explicit) await showStatus(locale);
}

async function showStatus(locale: SetupLocale): Promise<void> {
  const status = await telemetryStatus();
  console.log(translateSetup(locale, status.consent ? "telemetryOn" : "telemetryOff"));
  if (status.receipt) console.log(translateSetup(locale, "telemetryReceipt", status.receipt));
  if (status.blocked) console.log(translateSetup(locale, "telemetryBlocked"));
  if (status.pending) console.log(translateSetup(locale, "telemetryPending"));
}

async function readReport(response: Response) {
  if (response.status !== 200 || !response.body ||
      response.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    await response.body?.cancel();
    throw Error("Access unavailable");
  }
  const reader = response.body.getReader();
  const data = new Uint8Array(maxReportBytes);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > data.length) throw Error("Oversized report");
      data.set(value, size);
      size += value.length;
    }
  } finally {
    await reader.cancel();
  }
  return report.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, size))));
}

async function showRecords(locale: SetupLocale, prompt: PromptAdapter, receiver: Receiver): Promise<number> {
  const { keys, legacy } = accessKeys();
  if (legacy) console.log(translateSetup(locale, "telemetryLegacy"));
  if (!keys.length) {
    if (!legacy) console.log(translateSetup(locale, "telemetryNoAccess"));
    return legacy ? 1 : 0;
  }
  if (await prompt.text(translateSetup(locale, "telemetryRead", { host: new URL(accessURL).hostname }), "") !== "access") {
    console.log(translateSetup(locale, "telemetryCancelled"));
    return 0;
  }
  try {
    for (const key of keys) {
      // Recheck after the prompt and before display in case of reset or deletion.
      if (!accessKeys().keys.includes(key)) throw Error("Key expired");
      const response = await receiver(accessURL, {
        method: "POST", headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(5000), body: JSON.stringify({ access_secret: key }),
      });
      const result = await readReport(response);
      if (!accessKeys().keys.includes(key)) throw Error("Key expired");
      console.log(JSON.stringify(result, null, 2));
    }
    return legacy ? 1 : 0;
  } catch {
    console.error(translateSetup(locale, "telemetryAccessError"));
    return 1;
  }
}

// Rights requests have independent routes and never carry batches or public IDs.
export async function runTelemetry(args: string[], receiver: Receiver = telemetryReceiver): Promise<number> {
  const locale = resolveSetupLocale();
  const actions = ["status", "preview", "receipt", "enable", "pause", "disable", "access", "withdraw", "delete", "reset"];
  const [command] = args;
  if (args.length !== 1 || !actions.includes(command)) {
    console.log("gsc telemetry " + actions.join("|"));
    console.log(translateSetup(locale, "telemetryControls", { host: new URL(deletionURL).hostname }));
    return args.length === 1 && ["--help", "-h"].includes(command) ? 0 : 2;
  }
  try {
    if (command === "receipt") {
      console.log(JSON.stringify(await localReceipt(), null, 2));
      return 0;
    }
    if (command === "preview" || command === "status") {
      scope(locale);
      if (command === "preview") {
        console.log(translateSetup(locale, "telemetryNotice", { notice: NOTICE }));
        preview(locale);
      } else await showStatus(locale);
      return 0;
    }
    if (command === "disable" || command === "pause") {
      await disableTelemetry();
      await showStatus(locale);
      console.log(translateSetup(locale, "telemetryControls", { host: new URL(deletionURL).hostname }));
      return 0;
    }
    if (command === "withdraw" || command === "delete") {
      // The same explicit action stops sharing locally before any network I/O.
      let deadline: AbortSignal | undefined;
      const result = await deleteTelemetry(async proof => {
        if (!deadline) {
          console.log(translateSetup(locale, "telemetryErasing", { host: new URL(deletionURL).hostname }));
          deadline = AbortSignal.timeout(5000);
        }
        if (deadline.aborted) return false;
        const response = await receiver(deletionURL, {
          method: "POST", headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
          signal: deadline, body: JSON.stringify(proof),
        });
        void response.body?.cancel().catch(() => {});
        return response.status === 204;
      });
      console.log(translateSetup(locale, "telemetryOff"));
      console.log(translateSetup(locale, result === "none" ? "telemetryNone" :
        result === "unconfirmed" ? "telemetryUnconfirmed" :
        result === "pending" ? "telemetryPending" : "telemetryDeleted"));
      return result === "pending" || result === "unconfirmed" ? 1 : 0;
    }
    if ((command === "enable" || command === "access") && telemetryBlocked()) {
      console.error(translateSetup(locale, "telemetryBlocked"));
      return 1;
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error(translateSetup(locale, "telemetryInteractive"));
      return 1;
    }
    const prompt = terminalPromptAdapter(false);
    try {
      if (command === "access") return await showRecords(locale, prompt, receiver);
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

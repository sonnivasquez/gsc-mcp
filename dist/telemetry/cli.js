"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.offerTelemetry = offerTelemetry;
exports.runTelemetry = runTelemetry;
const policy_js_1 = require("./policy.js");
const flow_js_1 = require("../setup/flow.js");
const i18n_js_1 = require("../setup/i18n.js");
const preferences_js_1 = require("./preferences.js");
function preview(locale) {
    console.log((0, i18n_js_1.translateSetup)(locale, "telemetryDetails"));
    const example = {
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
async function offerTelemetry(prompt, locale, explicit = false) {
    if (!prompt.interactive || !process.stdout.isTTY)
        return;
    let asked = false;
    await (0, preferences_js_1.requestConsent)(explicit, locale, async () => {
        asked = true;
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryScope"));
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryNotice", { notice: preferences_js_1.NOTICE }));
        for (;;) {
            const answer = await prompt.text((0, i18n_js_1.translateSetup)(locale, "telemetryChoice"), "");
            if (answer !== "3")
                return answer === "1";
            preview(locale);
        }
    });
    if (asked || explicit)
        await showStatus(locale);
}
async function showStatus(locale) {
    const status = await (0, preferences_js_1.telemetryStatus)();
    console.log((0, i18n_js_1.translateSetup)(locale, status.consent ? "telemetryOn" : "telemetryOff"));
    if (status.receipt)
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryReceipt", status.receipt));
    if (status.blocked)
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryBlocked"));
    if (status.pending)
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryPending"));
}
// Deletion has its own route and never carries a batch or public ID.
async function runTelemetry(args, receiver = policy_js_1.telemetryReceiver) {
    const locale = (0, i18n_js_1.resolveSetupLocale)();
    const usage = "gsc telemetry status|preview|enable|disable|reset|delete";
    const [command] = args;
    if (args.length !== 1 || !["status", "preview", "enable", "disable", "reset", "delete"].includes(command)) {
        console.log(usage);
        return args.length === 1 && ["--help", "-h"].includes(command) ? 0 : 2;
    }
    try {
        if (command === "preview" || command === "status") {
            console.log((0, i18n_js_1.translateSetup)(locale, "telemetryScope"));
            if (command === "preview") {
                console.log((0, i18n_js_1.translateSetup)(locale, "telemetryNotice", { notice: preferences_js_1.NOTICE }));
                preview(locale);
            }
            else
                await showStatus(locale);
            return 0;
        }
        if (command === "disable") {
            await (0, preferences_js_1.disableTelemetry)();
            await showStatus(locale);
            return 0;
        }
        if (command === "delete") {
            const result = await (0, preferences_js_1.deleteTelemetry)(async ({ deletion_secret }) => {
                const response = await receiver(policy_js_1.deletionURL, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
                    signal: AbortSignal.timeout(1000), body: JSON.stringify({ deletion_secret }),
                });
                void response.body?.cancel().catch(() => { });
                return response.status === 204;
            });
            console.log((0, i18n_js_1.translateSetup)(locale, "telemetryOff"));
            console.log((0, i18n_js_1.translateSetup)(locale, result === "none" ? "telemetryNone" :
                result === "pending" ? "telemetryPending" : "telemetryDeleted"));
            return result === "pending" ? 1 : 0;
        }
        if (command === "enable" && (0, preferences_js_1.telemetryBlocked)()) {
            console.error((0, i18n_js_1.translateSetup)(locale, "telemetryBlocked"));
            return 1;
        }
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
            console.error((0, i18n_js_1.translateSetup)(locale, "telemetryInteractive"));
            return 1;
        }
        const prompt = (0, flow_js_1.terminalPromptAdapter)(false);
        try {
            if (command === "enable")
                await offerTelemetry(prompt, locale, true);
            else if (await prompt.text((0, i18n_js_1.translateSetup)(locale, "telemetryReset"), "") === "reset") {
                await (0, preferences_js_1.resetTelemetry)();
                await showStatus(locale);
            }
            else
                console.log((0, i18n_js_1.translateSetup)(locale, "telemetryCancelled"));
        }
        finally {
            prompt.close();
        }
        return 0;
    }
    catch {
        console.error((0, i18n_js_1.translateSetup)(locale, "telemetryError"));
        return 1;
    }
}

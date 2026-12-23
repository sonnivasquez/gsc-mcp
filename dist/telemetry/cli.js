"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.offerTelemetry = offerTelemetry;
exports.runTelemetry = runTelemetry;
const policy_js_1 = require("./policy.js");
const invitation_js_1 = require("./invitation.js");
const rights_js_1 = require("./rights.js");
const flow_js_1 = require("../setup/flow.js");
const i18n_js_1 = require("../setup/i18n.js");
const preferences_js_1 = require("./preferences.js");
function scope(locale) {
    if (!invitation_js_1.privateBuild)
        return console.log((0, i18n_js_1.translateSetup)(locale, "telemetryScope"));
    if (invitation_js_1.trial)
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryTrial", {
            start: new Date(invitation_js_1.trial.from).toISOString(), end: new Date(invitation_js_1.trial.until).toISOString(),
        }));
    if (!(0, invitation_js_1.invitation)())
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryTrialClosed"));
}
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
        scope(locale);
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryNotice", { notice: preferences_js_1.NOTICE }));
        for (;;) {
            const answer = await prompt.text((0, i18n_js_1.translateSetup)(locale, "telemetryChoice"), "");
            if (answer !== "3")
                return answer === "1";
            preview(locale);
        }
    });
    if (explicit && !asked && invitation_js_1.privateBuild)
        scope(locale);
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
async function readReport(response) {
    if (response.status !== 200 || !response.body ||
        response.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
        await response.body?.cancel();
        throw Error("Access unavailable");
    }
    const reader = response.body.getReader();
    const data = new Uint8Array(rights_js_1.maxReportBytes);
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            if (size + value.length > data.length)
                throw Error("Oversized report");
            data.set(value, size);
            size += value.length;
        }
    }
    finally {
        await reader.cancel();
    }
    return rights_js_1.report.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, size))));
}
async function showRecords(locale, prompt, receiver) {
    const { keys, legacy } = (0, preferences_js_1.accessKeys)();
    if (legacy)
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryLegacy"));
    if (!keys.length) {
        if (!legacy)
            console.log((0, i18n_js_1.translateSetup)(locale, "telemetryNoAccess"));
        return legacy ? 1 : 0;
    }
    if (await prompt.text((0, i18n_js_1.translateSetup)(locale, "telemetryRead"), "") !== "access") {
        console.log((0, i18n_js_1.translateSetup)(locale, "telemetryCancelled"));
        return 0;
    }
    try {
        for (const key of keys) {
            // Recheck after the prompt and before display in case of reset or deletion.
            if (!(0, preferences_js_1.accessKeys)().keys.includes(key))
                throw Error("Key expired");
            const response = await receiver(policy_js_1.accessURL, {
                method: "POST", headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
                credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
                signal: AbortSignal.timeout(5000), body: JSON.stringify({ access_secret: key }),
            });
            const result = await readReport(response);
            if (!(0, preferences_js_1.accessKeys)().keys.includes(key))
                throw Error("Key expired");
            console.log(JSON.stringify(result, null, 2));
        }
        return legacy ? 1 : 0;
    }
    catch {
        console.error((0, i18n_js_1.translateSetup)(locale, "telemetryAccessError"));
        return 1;
    }
}
// Rights requests have independent routes and never carry batches or public IDs.
async function runTelemetry(args, receiver = policy_js_1.telemetryReceiver) {
    const locale = (0, i18n_js_1.resolveSetupLocale)();
    const usage = "gsc telemetry status|preview|enable|disable|access|reset|delete";
    const [command] = args;
    if (args.length !== 1 || !["status", "preview", "enable", "disable", "access", "reset", "delete"].includes(command)) {
        console.log(usage);
        return args.length === 1 && ["--help", "-h"].includes(command) ? 0 : 2;
    }
    try {
        if (command === "preview" || command === "status") {
            scope(locale);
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
            const result = await (0, preferences_js_1.deleteTelemetry)(async (proof) => {
                const response = await receiver(policy_js_1.deletionURL, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
                    signal: AbortSignal.timeout(1000), body: JSON.stringify(proof),
                });
                void response.body?.cancel().catch(() => { });
                return response.status === 204;
            });
            console.log((0, i18n_js_1.translateSetup)(locale, "telemetryOff"));
            console.log((0, i18n_js_1.translateSetup)(locale, result === "none" ? "telemetryNone" :
                result === "pending" ? "telemetryPending" : "telemetryDeleted"));
            return result === "pending" ? 1 : 0;
        }
        if ((command === "enable" || command === "access") && (0, preferences_js_1.telemetryBlocked)()) {
            console.error((0, i18n_js_1.translateSetup)(locale, "telemetryBlocked"));
            return 1;
        }
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
            console.error((0, i18n_js_1.translateSetup)(locale, "telemetryInteractive"));
            return 1;
        }
        const prompt = (0, flow_js_1.terminalPromptAdapter)(false);
        try {
            if (command === "access")
                return await showRecords(locale, prompt, receiver);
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

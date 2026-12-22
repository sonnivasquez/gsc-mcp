import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/site";

export const Route = createFileRoute("/telemetry")({
  head: () => pageHead({
    path: "/telemetry",
    title: "Optional usage statistics and controls | gsc-mcp",
    description: "Review the optional usage counts, installation ID, country estimate and retention policy. Learn how to decline, withdraw or request deletion.",
  }),
  component: TelemetryPage,
});

const example = {
  schema: 1,
  installation_id: "0".repeat(64),
  counts: [
    { metric: "connected_day", period: "2026-12-18" },
    { metric: "active_client_week", period: "2026-W51", client: "other" },
    { metric: "active_version_week", period: "2026-W51", version: "1.4.0" },
  ],
};

function TelemetryPage() {
  const heading = "pt-5 font-display text-xl font-semibold text-ink";
  return (
    <article className="mx-auto max-w-3xl space-y-4 px-4 py-10 leading-relaxed text-ink-soft sm:px-6 sm:py-12 [overflow-wrap:anywhere]">
      <p className="font-mono text-xs tracking-wider text-cobalt-deep">NOTICE 1 · 22 DEC 2026</p>
      <h1 className="font-display text-[length:var(--ds-type-page)] font-semibold leading-tight tracking-tight text-ink">
        Optional usage statistics
      </h1>
      <p className="rounded-xl border border-line bg-paper p-5">
        <strong>Off by default worldwide.</strong> This build saves your choice locally.
        No usage counts leave your machine and there is no country lookup.
        All features work if you decline.
      </p>
      <h2 className={heading}>Your choice</h2>
      <p>
        Interactive setup can ask once per data directory. Press Enter to decline or
        choose the preview before deciding. Only you can opt in. Google sign-in, updates,
        an agent and unattended setup cannot give permission. If collection becomes
        available, consent would allow future MCP sessions to report usage.
      </p>
      <p>
        Run <code>gsc telemetry status</code> to check your choice and
        {" "}<code>gsc telemetry preview</code> for a fictional example.
        Use <code>gsc telemetry enable</code> to reconsider and
        {" "}<code>gsc telemetry disable</code> to withdraw offline.
        Set <code>GSC_TELEMETRY=0</code> in a client to block prompts and sharing for that process.
        The npm update check has a separate switch, <code>GSC_UPDATE_CHECK=0</code>.
      </p>
      <h2 className={heading} id="schema">What would be counted</h2>
      <p>
        Sonni Vasquez would use these counts to measure adoption, repeat use and
        upgrades, including the transition to 2.0. Consent creates a random installation ID
        in <code>.gsc-telemetry.json</code> under <code>GSC_DATA_DIR</code>.
        Clients sharing that directory share the ID across versions. Separate directories
        or a reset can produce multiple IDs on one device. A first observation can be
        an existing installation. Counts cannot identify the number of people or devices.
      </p>
      <p>
        Schema 1 contains the ID and counters by UTC day, ISO week or month.
        They cover first observation and origin when known, daily connection,
        successful activity, weekly client family and version, and first success
        within seven days for known new installations. Local period markers avoid repeats.
        Sites, URLs, search queries, prompts, credentials and Search Console data are excluded.
      </p>
      <pre aria-label="Fictional usage counts" className="overflow-x-auto rounded-xl bg-panel p-5 text-sm text-bright">
        <code>{JSON.stringify(example, null, 2)}</code>
      </pre>
      <h2 className={heading}>Where the counts would go</h2>
      <p>
        Cloudflare would process requests, potentially across borders. Only after consent,
        on first observation and weekly activity, the receiver would use Cloudflare’s
        IP-based country estimate. A VPN can change the estimate. The receiver would keep
        country totals, derived keys for deduplication and aggregate counts for up to
        90 days. It would discard the raw ID and IP. Provider logs are separate and
        must be reviewed before collection starts.
      </p>
      <h2 className={heading}>Deletion and your rights</h2>
      <p>
        Before uninstalling, run <code>gsc telemetry delete</code> to stop sharing and
        check for deletion keys. After a transmission, a private key may remain locally
        for up to 90 days. Only an explicit deletion request sends it. The receiver
        would remove linked records and retain a suppression marker for up to 90 days.
        Group totals cannot be traced back for subtraction.
      </p>
      <p>
        The remote service is disconnected. If deletion is pending, keep the directory
        and retry when available. Confirming <code>gsc telemetry reset</code> discards
        local keys and leaves sharing off. It cannot erase remote records.
      </p>
      <p>
        Contact <a className="underline" href="https://sonnivasquez.com">Sonni Vasquez</a>,
        the maintainer, about access, correction, deletion or objections.
        Keep IDs and keys out of public issues. A confidential request channel must
        be confirmed before any pilot. You can also contact your local data protection authority.
      </p>
      <a className="inline-block text-cobalt-deep underline" href="https://github.com/sonnivasquez/gsc-mcp/commits/main/web/src/routes/telemetry.tsx">
        Notice history on GitHub
      </a>
    </article>
  );
}

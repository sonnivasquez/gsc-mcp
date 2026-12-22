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
      <p className="font-mono text-xs tracking-wider text-cobalt-deep">NOTICE 4 · 22 DEC 2026</p>
      <h1 className="font-display text-[length:var(--ds-type-page)] font-semibold leading-tight tracking-tight text-ink">
        Optional usage statistics
      </h1>
      <p className="rounded-xl border border-line bg-paper p-5">
        <strong>Off by default worldwide.</strong> Interactive setup asks once per data
        directory. Press Enter to decline or choose the preview before deciding.
        All features work either way.
      </p>
      <h2 className={heading}>Your choice</h2>
      <p>
        Until you agree, the MCP creates no installation ID, sends no usage counts
        and makes no country lookup. Signing in to Google, installing an update,
        starting an MCP client and running unattended setup cannot grant consent.
      </p>
      <p>
        If other people use your data directory, leave sharing off or use a private
        directory. All clients using it share one choice. Earlier trial permissions
        do not carry over to this notice.
      </p>
      <p>
        Run <code>gsc telemetry status</code> to check your choice and the version,
        language and time of any current acceptance. These details stay on your device.
        Use <code>gsc telemetry preview</code> for a fictional example.
        Run <code>gsc telemetry enable</code> to decide in a terminal, then reconnect
        the MCP. Use <code>gsc telemetry disable</code> to withdraw offline.
        Set <code>GSC_TELEMETRY=0</code> in a client to block prompts and sharing for that process.
        The npm update check has a separate switch, <code>GSC_UPDATE_CHECK=0</code>.
      </p>
      <h2 className={heading} id="schema">What we count after consent</h2>
      <p>
        Sonni Vasquez, an individual based in Peru, is the data controller for these
        statistics. With your consent, he measures adoption, repeat use and
        upgrades, including the transition to 2.0. He does not sell these records, use them
        for ads or match them to Google accounts. Consent creates a random installation ID
        in <code>.gsc-telemetry.json</code> under <code>GSC_DATA_DIR</code>.
        Clients sharing that directory share the ID across versions. Separate directories
        or a reset can produce multiple IDs on one device. A first observation can be
        an existing installation. Counts cannot identify the number of people or devices.
      </p>
      <p>
        Schema 1 contains the ID and counters by UTC day, ISO week or month.
        They cover first observation, daily connection, successful activity,
        weekly client family, version and version changes. Version 1.4.0 reports
        the origin as unknown or reactivated after a previous opt-in. It cannot
        establish when you installed the package.
        Local period markers avoid repeats.
        Sites, URLs, search queries, prompts, credentials and Search Console data are excluded.
      </p>
      <pre aria-label="Fictional usage counts" className="overflow-x-auto rounded-xl bg-panel p-5 text-sm text-bright">
        <code>{JSON.stringify(example, null, 2)}</code>
      </pre>
      <h2 className={heading}>Where the counts go</h2>
      <p>
        New MCP connections send these counts to <code>telemetry.gscmcp.dev</code>.
        Cloudflare handles your IP address and connection metadata to deliver and
        protect requests. The receiver uses an approximate country only on first
        observation and weekly activity after consent. A VPN can change the estimate.
        The application stores country totals and discards the raw ID and IP address.
        Derived keys can still link activity from the same directory.
      </p>
      <p>
        The statistics database runs in the European Union. Cloudflare and its
        {" "}<a className="underline" href="https://www.cloudflare.com/gdpr/subprocessors/">service providers</a>
        {" "}may process requests or provide support in other countries. Contact us
        for information about the safeguards applicable to your location.
      </p>
      <h2 className={heading}>How long records last</h2>
      <p>
        We keep linked activity and grouped totals for up to 90 days in the active
        database. Earlier states can remain recoverable for up to 30 more days after
        deletion or expiry through
        {" "}<a className="underline" href="https://developers.cloudflare.com/d1/reference/time-travel/">Cloudflare D1 Time Travel</a>.
        Infrastructure and security logs have separate retention periods.
      </p>
      <h2 className={heading}>Access, deletion and your rights</h2>
      <p>
        From notice 4, run <code>gsc telemetry access</code> in a private terminal.
        Type <code>access</code> to send a separate read key for each available identity.
        Enter cancels. You can still check after withdrawing without restarting sharing,
        for up to 90 days from the last attempted send. Earlier trial keys support deletion only.
      </p>
      <p>
        Each report shows unexpired activity for one key by UTC day, metric and period,
        including client family or version where applicable and eligibility for the activation metric.
        An empty list only means no current activity matched. Reports exclude grouped country
        totals, recovery copies and replay prevention markers.
      </p>
      <p>
        Before uninstalling, run <code>gsc telemetry delete</code> to stop sharing and
        request removal of linked activity. Withdrawing offline stops future sharing.
        It leaves any deletion key usable for up to 90 days from the last transmission
        attempt. Only an explicit deletion request sends that key. The receiver
        removes linked activity and keeps a marker for up to 90 days to prevent
        replay. Grouped totals remain until expiry.
      </p>
      <p>
        If deletion is pending, keep the directory
        and retry when available. Confirming <code>gsc telemetry reset</code> discards
        local keys and leaves sharing off. It cannot erase remote records.
      </p>
      <p>
        Sonni Vasquez personally handles requests for access, correction, deletion,
        restriction, portability or objections under applicable law.
        Write privately to <a className="underline" href="mailto:privacy@gscmcp.dev">privacy@gscmcp.dev</a>.
        If you lost your directory, we may be unable to associate a record with you by email.
        The message and your email address are used to handle the request separately
        from usage statistics. Cloudflare forwards email to the controller’s Gmail inbox.
        Both providers may process it abroad. He manually reviews and deletes correspondence
        30 days after closing each case. He documents any exception and keeps only the minimum
        necessary for a legal obligation or pending claim while it lasts.
        This deadline covers correspondence under his control.
        {" "}<a className="underline" href="https://developers.cloudflare.com/email-service/observability/logs/">Cloudflare logs</a>
        {" "}and <a className="underline" href="https://policies.google.com/technologies/retention">Google backups</a>
        {" "}have separate lifecycles. Never include credentials, installation IDs, preference files or keys. You can also contact your local data protection authority.
      </p>
      <a className="inline-block text-cobalt-deep underline" href="https://github.com/sonnivasquez/gsc-mcp/commits/main/web/src/routes/telemetry.tsx">
        Notice history on GitHub
      </a>
    </article>
  );
}

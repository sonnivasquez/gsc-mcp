import { createFileRoute } from "@tanstack/react-router";
import { Guide, guideHead } from "@/components/guide";
import { MAINTAINER } from "@/lib/site";

const info = {
  path: "/guides/google-search-console-mcp-comparison",
  title: "Google Search Console MCP Servers Compared — Features & Setup",
  heading: "Google Search Console MCP servers compared",
  description:
    "Compare six Google Search Console MCP servers by Claude setup, data storage, permissions, URL inspection, AI search reporting and price.",
  reviewed: "2026-12-29",
} as const;

export const Route = createFileRoute("/guides/google-search-console-mcp-comparison")({
  head: () => guideHead(info),
  component: Comparison,
});

const servers = [
  {
    name: "GSC MCP",
    url: MAINTAINER.github,
    setup: "Local · Quick Connect",
    cost: "Free · Apache 2.0",
    inspection: "On demand",
    ai: "Combined",
    access: "Read-only with Quick Connect",
    detail: (
      <>
        Choose this for a local Node.js or Bun setup without creating a Google Cloud project. Select
        properties during setup. Credentials stay on your machine. Claude Desktop, Claude Code, Cursor and
        Codex can use the same server. Write operations require a separate credential setup. See{" "}
        <a href="/docs/credentials">access modes</a>.
      </>
    ),
  },
  {
    name: "AminForou mcp-gsc",
    url: "https://github.com/AminForou/mcp-gsc",
    setup: "Local · Own Cloud project",
    cost: "Free · MIT",
    inspection: "Batches of up to 10",
    ai: "Combined",
    access: "Sitemap writes supported",
    detail: (
      <>
        A fit for teams using Python and their own Google credentials. The project documents Claude Desktop,
        Cursor and Codex CLI, local OAuth token storage and a service account option. Review granted scopes
        before enabling tools that submit or delete sitemaps.
      </>
    ),
  },
  {
    name: "Suganthan’s GSC MCP",
    url: "https://github.com/Suganthan-Mohanadasan/Suganthans-GSC-MCP",
    setup: "Local · Own Cloud project",
    cost: "Free · Apache 2.0",
    inspection: "On demand",
    ai: "Combined",
    access: "Read-only or full",
    detail: (
      <>
        Consider this for <code>click_loss_breakdown</code> in Claude Desktop or Code. It caches OAuth tokens
        locally. The <a href="https://suganthan.com/blog/google-search-console-mcp-server/">setup guide</a>{" "}
        and repository cover Google Cloud configuration. Check the consent screen because the setup flow and
        manual scope setting can have different defaults.
      </>
    ),
  },
  {
    name: "GSC Wizard",
    url: "https://www.gscwizard.com/google-search-console-mcp.html",
    setup: "Hosted · Google sign-in",
    cost: "7-day trial, then from €17/month",
    inspection: "Bulk inspection",
    ai: "Unconfirmed",
    access: "Read-only GSC connection",
    detail: (
      <>
        Consider this for bulk checks across client properties. Wizard stores reporting data in ClickHouse and
        documents access from Claude, ChatGPT and Cursor. Connect through sign-in or a revocable API key.
        Check the <a href="https://www.gscwizard.com/pricing.html">property limits by plan</a>.
      </>
    ),
  },
  {
    name: "Windsor.ai",
    url: "https://windsor.ai/connect/google-search-console-mcp/",
    setup: "Hosted · Google sign-in",
    cost: "Free for one source, paid for more",
    inspection: "Unavailable",
    ai: "Unconfirmed",
    access: "Read-only for GSC",
    detail: (
      <>
        A fit for questions that join Search Console with GA4 or ad spend. The hosted connector processes
        requests through Windsor and supports Claude, ChatGPT and Gemini. Confirm retention terms and budget
        for multiple sources. Windsor explicitly excludes URL inspection from this connector.
      </>
    ),
  },
  {
    name: "Coupler.io",
    url: "https://www.coupler.io/mcp/google-search-console",
    setup: "Hosted · Synced data",
    cost: "Free and paid plans",
    inspection: "Synced fields",
    ai: "Unconfirmed",
    access: "Reads synced data",
    detail: (
      <>
        Consider this for a shared reporting dataset in Claude, ChatGPT or Cursor. Coupler syncs the fields
        you select, including inspection results. Check the last refresh before investigating a release. The
        documentation reviewed leaves on-demand inspection and write access unconfirmed. Check{" "}
        <a href="https://www.coupler.io/pricing">MCP destinations and refresh limits</a>.
      </>
    ),
  },
];

const columns = [
  ["setup", "Setup"],
  ["access", "Access"],
  ["inspection", "URL inspection"],
  ["ai", "AI search"],
  ["cost", "Cost"],
] as const;

function Matrix() {
  return (
    <div
      className="overflow-x-auto rounded-lg border border-line"
      role="region"
      aria-label="Feature table, scroll horizontally for more columns"
      tabIndex={0}
    >
      <table className="w-full min-w-[50rem] [overflow-wrap:normal] text-left text-sm leading-5">
        <caption className="sr-only">Six Search Console connectors and their documented capabilities</caption>
        <thead className="bg-panel text-ink">
          <tr>
            <th scope="col" className="sticky left-0 bg-panel p-3">
              Server
            </th>
            {columns.map(([key, label]) => (
              <th scope="col" className="p-3" key={key}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {servers.map((server, index) => (
            <tr key={server.name} className="border-t border-line">
              <th scope="row" className="sticky left-0 w-32 bg-paper p-3 font-medium">
                <a href={`#server-${index}`}>{server.name}</a>
              </th>
              {columns.map(([key]) => (
                <td key={key} className="p-3 align-top">
                  {server[key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Comparison() {
  return (
    <Guide
      info={info}
      summary="Start with the question you want to ask. Checking a canonical after a release calls for a fresh URL inspection. Comparing organic clicks with ad spend calls for a connector that can read both sources."
      intro={[
        "One difference between Google Search Console MCP servers is how they get their data. A connector that syncs reports overnight can show you last month’s trends. If you fixed a redirect this morning, you’ll want a server that can request a URL inspection on demand. Even then, check the crawl date to see whether Google has visited the page since the fix.",
        "The six options below also differ in who manages the connection to Google. Three run on your computer. Of those, GSC MCP offers read-only Quick Connect, while the other two use your own Google Cloud project. The three hosted services manage the connection for you, so it’s worth checking what they store and how often they refresh it.",
      ]}
      sections={[
        {
          id: "features",
          title: "Feature comparison",
          content: (
            <>
              <p>
                I maintain GSC MCP. We checked its CLI setup previews and ran a separate live URL inspection.
                The five other entries reflect the linked vendor documentation. The table covers each
                provider’s named connector.
              </p>
              <p className="text-sm xl:hidden">Scroll across the table to compare all five features.</p>
              <Matrix />
              <p className="text-sm">
                “Combined” means the connector documents Search Console reporting for AI Overviews and AI Mode
                together. “Unconfirmed” means the reviewed source did not establish support. Prices exclude
                your assistant subscription.
              </p>
            </>
          ),
        },
        {
          id: "gsc-mcp",
          title: "Where GSC MCP stands out",
          content: (
            <>
              <p>
                GSC MCP combines Search Console reports with checks on the pages themselves. Suppose you moved
                a product page last week and its clicks dropped. You can check the old and new URLs, inspect
                the redirect and measure the change in the same conversation.
              </p>
              <h3>Compare the live page with Search Console data</h3>
              <p>
                Run a <a href="/docs/audits#page">page audit</a> to see the HTML the server returns today
                alongside clicks, impressions and queries for that exact URL. Check whether the new title
                still describes what people searched for and whether the canonical points to the intended URL.
                The audit reads the HTML before JavaScript runs.
              </p>
              <h3>Trace the old URL to its destination</h3>
              <p>
                Give the <a href="/docs/audits#migration">migration audit</a> the old URL, the intended new
                URL and the move date. Compare the current redirect with Google’s last recorded inspection. If
                Google last crawled the page before the move, its report may still reflect the old setup.
              </p>
              <h3>Measure what changed</h3>
              <p>
                Compare clicks before and after the move with similar pages that stayed in place. If those
                pages also lost traffic, investigate a broader drop in demand. The comparison alone can’t
                establish the cause. You can run it once or enable <a href="/docs/history">local history</a>{" "}
                to save snapshots for a follow-up.
              </p>
            </>
          ),
        },
        {
          id: "options",
          title: "Setup and data handling",
          content: servers.map((server, index) => (
            <section key={server.name} className="space-y-2 border-b border-line pb-6">
              <h3 id={`server-${index}`} className="scroll-mt-24 text-xl">
                {server.name}
              </h3>
              <p>{server.detail}</p>
              <a className="text-sm" href={server.url}>
                Review {server.name} documentation
              </a>
            </section>
          )),
        },
        {
          id: "choose",
          title: "Which one fits your work?",
          content: (
            <>
              <h3>You need Claude to check a page today</h3>
              <p>
                For local read-only access without setting up a Google Cloud project, follow the{" "}
                <a href="/guides/google-search-console-claude">Claude setup guide</a>. For hosted bulk
                inspection, review GSC Wizard’s limits. Even a fresh API request reports Google’s last
                recorded crawl.
              </p>
              <h3>You want to measure Google AI search traffic</h3>
              <p>
                Start with one of the three local options that document the combined report. In GSC MCP, check{" "}
                <code>generativeAi</code> availability first. Use the same dates and filters for the AI and
                web totals. Adding them would count AI clicks twice. See the{" "}
                <a href="/docs/analytics#generative-ai">worked example</a>.
              </p>
              <h3>You manage client data</h3>
              <p>
                Check which properties the credential can read, what the assistant receives, and how to revoke
                access. With a local server the assistant still receives tool results. For a hosted service,
                also ask how long synced records survive after disconnection and who can query them.
              </p>
            </>
          ),
        },
        {
          id: "method",
          title: "How to verify a connector",
          content: (
            <>
              <p>
                Use a single test property and ask each candidate for the same seven complete days of web
                clicks. Compare the result with the Search Console chart. Then ask for the canonical and crawl
                time of one URL. Record whether the connector requested an inspection or read an earlier sync.
              </p>
              <p>
                Check the permissions granted by Google before approving a tool call. For a local example,{" "}
                <a href="/#demo">watch the setup and inspection walkthrough</a>.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}

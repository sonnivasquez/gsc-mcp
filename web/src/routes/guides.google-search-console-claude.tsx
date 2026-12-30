import { createFileRoute } from "@tanstack/react-router";
import { CopyButton } from "@/components/copy-button";
import { CmdBlock } from "@/components/doc";
import { Guide, guideHead } from "@/components/guide";
import { PKG_NAME } from "@/lib/site";

const info = {
  path: "/guides/google-search-console-claude",
  title: "Google Search Console MCP for Claude — Free Setup Guide",
  heading: "How to Connect Google Search Console to Claude",
  description:
    "Set up read-only Google Search Console MCP in Claude Desktop or Claude Code, verify your first URL inspection and try ten SEO prompts.",
  reviewed: "2026-12-29",
} as const;

export const Route = createFileRoute("/guides/google-search-console-claude")({
  head: () => guideHead(info),
  component: ClaudeGuide,
});

const prompts: [string, string][] = [
  [
    "Find lost clicks",
    "Compare the last 28 complete days with the preceding 28 for sc-domain:example.com. Rank pages by lost web clicks and show both dates, clicks, impressions and CTR.",
  ],
  [
    "Check a canonical",
    "Inspect https://example.com/ on sc-domain:example.com. Show indexing status, last crawl and both canonicals. Flag any mismatch and keep the check read-only.",
  ],
  [
    "Prioritize title edits",
    "For sc-domain:example.com over the last 28 complete days, find queries with 500+ impressions and average position 3–8. List low-CTR candidates and their top landing pages.",
  ],
  [
    "Separate mobile traffic",
    "Compare mobile and desktop web CTR by page for sc-domain:example.com over the last 28 complete days. Include impressions and position so I can check for ranking differences.",
  ],
  [
    "Review a release",
    "Inspect https://example.com/ on sc-domain:example.com. Was the last crawl after my deployment? Ask for my timestamp and time zone before comparing.",
  ],
  [
    "Check sitemap errors",
    "List sitemaps for sc-domain:example.com with the last download time, warnings and errors. Flag missing data and leave every sitemap unchanged.",
  ],
  [
    "Look for competing pages",
    "For sc-domain:example.com, show queries with multiple ranking URLs in the last 28 complete days. Break down clicks by URL and flag cases for manual intent review.",
  ],
  [
    "Measure AI traffic",
    "Check generativeAi availability for sc-domain:example.com. Compare total Google AI feature clicks with all web clicks for the same 28 complete days. Report the share only if both totals are available and web clicks exceed zero.",
  ],
  [
    "Locate a regional drop",
    "Compare web clicks by country for sc-domain:example.com across the last two complete weeks. Which countries account for the largest absolute losses? Show the dates and gains elsewhere.",
  ],
  [
    "Spot missing days",
    "Chart daily web impressions for sc-domain:example.com over the last 30 days. Label partial data and distinguish absent rows from reported zeros.",
  ],
];

function ClientSetup({ desktop }: { desktop: boolean }) {
  const target = desktop ? "desktop" : "code";
  const name = desktop ? "Claude Desktop" : "Claude Code";
  return (
    <>
      <p>
        {desktop ? (
          <>
            Quit Claude Desktop. Run this command in a terminal to add a local server to{" "}
            <code>claude_desktop_config.json</code>.
          </>
        ) : (
          <>
            Check that <code>claude --version</code> works in your terminal. Run the command below in that
            same shell. Setup calls <code>claude mcp add</code> at user scope, so the server is available
            across projects.
          </>
        )}
      </p>
      <CmdBlock
        title={name}
        command={`gsc setup --client ${target} --auth shared --access readonly`}
        copyLabel={`Copy ${name} setup`}
      />
      <p>
        Sign in through Google with the account that has Search Console access. Select the property you need
        and review the proposed change before approving it.{" "}
        {desktop ? (
          <>
            Reopen Desktop and look for <code>gsc</code> in the tools menu of a new chat.
          </>
        ) : (
          <>
            Run <code>claude mcp list</code>, then start a fresh Claude Code session and check{" "}
            <code>/mcp</code> for <code>gsc</code>.
          </>
        )}
      </p>
      <figure>
        <a href={`/guides/${target}.png`} aria-label={`Open the full-size ${name} setup preview`}>
          <img
            loading="lazy"
            width="1280"
            height="720"
            className="w-full rounded-xl border border-line"
            src={`/guides/${target}.png`}
            alt={
              desktop
                ? "CLI preview showing a read-only Desktop entry restricted to the example domain."
                : "CLI preview of the user-scoped Claude Code registration with read-only access."
            }
          />
        </a>
        <figcaption className="mt-2 text-sm">
          Setup preview from GSC MCP 1.3.2 using <code>--dry-run</code> and a sample property. Open the image
          to enlarge it.
        </figcaption>
      </figure>
    </>
  );
}

function ClaudeGuide() {
  return (
    <Guide
      info={info}
      summary="Claude can check which pages lost clicks, inspect an indexed URL and compare search performance across devices. Install the local MCP server once, then follow the instructions for your Claude client."
      intro={[
        "When a page loses clicks, you might want to know which queries changed and whether Google still indexes the right URL. With Google Search Console connected to Claude, you can ask both questions in the same conversation. GSC MCP runs on your computer and retrieves the data from the property you select.",
        "Quick Connect uses a read-only Google sign-in, so you can get started without creating a Google Cloud project. Choose Claude Desktop to work in a chat window or Claude Code to stay in your terminal. Either way, you’ll check the connection by asking Claude which URL Google chose as canonical.",
      ]}
      sections={[
        {
          id: "install",
          title: "Install GSC MCP",
          content: (
            <>
              <p>
                You’ll need Node.js 22 or later for these commands, Claude Desktop or Claude Code on the same
                computer, and a Google account with access to a Search Console property. Run the commands in
                your terminal. Keep credentials out of chat.
              </p>
              <CmdBlock
                title="Install with npm"
                command={`npm install -g ${PKG_NAME}\ngsc --version`}
                copyLabel="Copy install commands"
              />
              <p>
                Once the terminal prints a version number, follow the steps for your client below. To see how
                the one-command installer works, <a href="/#demo">watch the Quick Connect demo</a>.
              </p>
            </>
          ),
        },
        { id: "desktop", title: "Claude Desktop", content: <ClientSetup desktop /> },
        { id: "code", title: "Claude Code", content: <ClientSetup desktop={false} /> },
        {
          id: "verify",
          title: "Verify your first query",
          content: (
            <>
              <CmdBlock
                title="Check local setup and Google access"
                command={"gsc doctor\ngsc auth status --online"}
                copyLabel="Copy connection checks"
              />
              <p>
                In Claude, ask “Which Search Console properties can you access?” Review the tool call. Copy
                the exact ID from the answer. Domain properties use <code>sc-domain:example.com</code> and
                URL-prefix properties look like <code>https://example.com/</code>.
              </p>
              <p>
                Try “Check a canonical” below with your own property and URL. A successful inspection can
                still report an unindexed page. Compare the crawl time with your last deployment before
                interpreting the result.
              </p>
            </>
          ),
        },
        {
          id: "prompts",
          title: "10 SEO prompts for Claude",
          content: (
            <>
              <p>
                Replace the example property and URLs before sending. Ask for the dates and filters used so
                you can reproduce the results in Search Console.
              </p>
              <ol className="divide-y divide-line">
                {prompts.map(([name, prompt], index) => (
                  <li key={name} className="py-5">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <h3>
                        {index + 1}. {name}
                      </h3>
                      <CopyButton text={prompt} label={`Copy prompt: ${name}`} targetId={`prompt-${index}`} />
                    </div>
                    <p id={`prompt-${index}`} tabIndex={-1}>
                      {prompt}
                    </p>
                  </li>
                ))}
              </ol>
            </>
          ),
        },
        {
          id: "troubleshooting",
          title: "Troubleshooting",
          content: (
            <>
              <h3>Claude cannot find the tools</h3>
              <p>
                Check <code>gsc --version</code> in a fresh terminal. Fully quit and reopen Desktop, or check
                the server status in Code with <code>/mcp</code>. See the{" "}
                <a href="/docs/troubleshooting#no-tools">client checklist</a> and Anthropic’s guides for{" "}
                <a href="https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop">
                  Desktop
                </a>{" "}
                and <a href="https://code.claude.com/docs/en/mcp">Code</a>.
              </p>
              <h3>The property is missing or access is denied</h3>
              <p>
                Check the signed-in Google account, the property selection in setup and the exact property ID.
                For a URL prefix, match the protocol, host and path. Run setup again if the selected account
                or property needs to change.
              </p>
              <h3>Totals differ from the Search Console chart</h3>
              <p>
                Match the date range, search type and filters. Request property totals separately because a
                list of top queries can omit traffic. See{" "}
                <a href="/docs/analytics">Search Analytics examples</a>.
              </p>
            </>
          ),
        },
        {
          id: "faq",
          title: "Frequently asked questions",
          content: (
            <>
              <h3>Is the connector free?</h3>
              <p>
                GSC MCP is free and open source. Your Claude plan and usage limits apply separately.{" "}
                <a href="/guides/google-search-console-mcp-comparison">Compare local and hosted connectors</a>
                .
              </p>
              <h3>What data does Claude see?</h3>
              <p>
                The server stores credentials locally. Claude receives the results of approved tool calls.
                Limit setup to the properties you need and review your organization’s policies before using
                client data. See <a href="/docs/credentials">credential options</a>.
              </p>
              <h3>Can this setup request indexing?</h3>
              <p>
                These commands grant read-only access. Inspection reports Google’s last known state. Use
                Search Console’s URL Inspection interface to request a fresh crawl of an ordinary page.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}

import { INSTALL_PROMPT } from "@/lib/install-prompt";
import { AgentInstall } from "@/components/agent-install";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Eye, Lock, Server, ShieldCheck, Terminal } from "lucide-react";
import { useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { ClientLogo } from "@/components/client-logo";
import { CopyButton } from "@/components/copy-button";
import { GitHubIcon } from "@/components/github-icon";
import { HomeFaq } from "@/components/home-faq";
import { ProductDemo } from "@/components/product-demo";
import { HomeUseCases } from "@/components/home-questions";
import { FeaturedExample } from "@/components/home-use-cases";
import { InstallWorkbench } from "@/components/install-workbench";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CLIENTS, MAINTAINER, QUICK_SETUP_COMMAND, TOKEN_DIR, pageHead, type Runtime } from "@/lib/site";
import { homeStructuredData, toJsonLd } from "@/lib/structured-data";
import { CANONICAL_TOOLS } from "@/lib/tools";

const HOME_DESCRIPTION =
  "Run Google Search Console MCP locally with Claude, Cursor or Codex. Read-only Quick Connect lets you inspect URLs without creating a Google Cloud project.";

export const Route = createFileRoute("/")({
  head: () => {
    const structured = homeStructuredData(HOME_DESCRIPTION);
    return {
      ...pageHead({
        path: "/",
        title: "Google Search Console MCP Server for Claude, Cursor & Codex",
        description: HOME_DESCRIPTION,
      }),
      scripts: structured.map((data) => ({
        type: "application/ld+json",
        children: toJsonLd(data),
      })),
    };
  },
  component: HomePage,
});

const HERO_RUNTIMES: readonly Runtime[] = ["node", "bun"];
const HERO_RUNTIME_LABEL = { bun: "bun", node: "npm" } as const;
const NAMED_CLIENTS = CLIENTS.filter(
  (client) => client.kind !== "generic" && client.kind !== "print",
);

function HeroSetup() {
  const [runtime, setRuntime] = useState<Runtime | "agent" | "curl">("curl");
  return (
    <div id="hero-setup" className="home-setup">
      <Tabs value={runtime} onValueChange={(value) => setRuntime(value as Runtime | "agent" | "curl")} className="home-underline-tabs">
        <TabsList aria-label="Choose your installation method">
          <TabsTrigger value="curl">curl</TabsTrigger>
          {HERO_RUNTIMES.map((entry) => <TabsTrigger key={entry} value={entry}>{HERO_RUNTIME_LABEL[entry]}</TabsTrigger>)}
          <TabsTrigger value="agent">AI agent</TabsTrigger>
          <span className="home-terminal-label" aria-hidden="true"><Terminal className="size-3.5" />setup</span>
        </TabsList>
        {HERO_RUNTIMES.map((entry) => (
          <TabsContent key={entry} value={entry} className="home-command-row">
            <span className="home-command-prefix" aria-hidden="true">$</span>
            <pre tabIndex={0} role="group" aria-label={`${HERO_RUNTIME_LABEL[entry]} setup command: scrollable code`}>
              <code id={`hero-setup-${entry}`} tabIndex={-1}>{QUICK_SETUP_COMMAND[entry]}</code>
            </pre>
            <CopyButton text={QUICK_SETUP_COMMAND[entry]} label={`Copy ${HERO_RUNTIME_LABEL[entry]} setup command`} targetId={entry === runtime ? `hero-setup-${entry}` : undefined} className="home-copy" />
          </TabsContent>
        ))}
        <TabsContent value="curl" className="home-command-row">
          <span className="home-command-prefix" aria-hidden="true">$</span>
          <pre tabIndex={0} role="group" aria-label="curl installation command: scrollable code">
            <code id="hero-setup-curl" tabIndex={-1}>{"curl -fsSL https://gscmcp.dev/install.sh | sh"}</code>
          </pre>
          <CopyButton text="curl -fsSL https://gscmcp.dev/install.sh | sh" label="Copy curl installation command" targetId={runtime === "curl" ? "hero-setup-curl" : undefined} className="home-copy" />
        </TabsContent>
        <TabsContent value="agent" className="home-command-row items-start">
          <pre tabIndex={0} role="group" aria-label="AI agent installation prompt: scrollable text" className="whitespace-pre-wrap">
            <code id="hero-setup-agent" tabIndex={-1}>{INSTALL_PROMPT}</code>
          </pre>
          <CopyButton text={INSTALL_PROMPT} label="Copy AI agent installation prompt" targetId={runtime === "agent" ? "hero-setup-agent" : undefined} className="home-copy" />
        </TabsContent>
      </Tabs>
      <p className="border-t border-line px-4 py-3 text-sm leading-relaxed text-ink-soft">
        Optional usage statistics are off by default. Press Enter to decline.{" "}
        <a href="/telemetry" className="underline">What would be shared?</a>
      </p>
    </div>
  );
}

function HomePage() {
  return (
    <div data-home-theme>
      <section className="home-hero home-container" aria-labelledby="hero-heading">
        <div className="home-hero-content">
          <h1 id="hero-heading">Google Search Console <span className="block">MCP server</span></h1>
          <p className="home-hero-description">
            Ask Claude, Cursor or Codex which pages lost clicks or whether Google indexed a URL.
            Use{" "}
            <Link to="/docs/credentials" hash="quick-connect" className="whitespace-nowrap font-medium text-cobalt-deep underline underline-offset-4 hover:text-cobalt">
              Quick Connect
            </Link>{" "}
            for read-only access without creating a Google Cloud project.
          </p>
          <HeroSetup />
          <div className="home-hero-actions">
            <Button asChild size="lg" className="home-primary h-auto max-w-full min-h-11 py-2 text-center leading-snug whitespace-normal"><Link to="/docs">Setup guide<ArrowRight aria-hidden="true" /></Link></Button>
            <a href="#case-indexing" className="home-text-link">See a URL inspection</a>
          </div>
          <ul className="home-product-facts">
            <li><ShieldCheck aria-hidden="true" />{CANONICAL_TOOLS.length} tools</li>
            <li><Lock aria-hidden="true" />Read-only by default</li>
            <li><Server aria-hidden="true" />Runs locally</li>
            <li><Eye aria-hidden="true" />Provider-visible results</li>
          </ul>
        </div>
        <FeaturedExample />
        <div className="home-clients">
          <p>Choose your client for setup instructions</p>
          <ul>
            {NAMED_CLIENTS.map((client) => (
              <li key={client.kind}>
                <Link to="/docs/clients" search={{ client: client.kind }} hash="connect" className="home-client-link">
                  <ClientLogo kind={client.kind} />
                  <span>{client.label}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link to="/docs/clients" search={{ client: "opencode" }} hash="connect" className="home-client-link">
                <ClientLogo kind="opencode" /><span>OpenCode</span>
              </Link>
            </li>
            <li className="home-client-other">
              <Link to="/docs/clients" hash="other-clients" className="home-client-link">
                <span className="home-client-more" aria-hidden="true">···</span>
                <span>Other clients</span>
                <ArrowRight aria-hidden="true" className="home-client-arrow" />
              </Link>
            </li>
          </ul>
        </div>
      </section>

      <ProductDemo />
      <HomeUseCases />

      <section id="tools" aria-labelledby="tools-heading" className="home-container home-tools">
        <div className="home-tools-heading home-section-heading">
          <div>
            <h2 id="tools-heading">MCP tools and guides</h2>
            <p>Find a tool by task, check its access requirements or follow a worked example.</p>
          </div>
          <Link to="/docs/tools" className="home-text-link">Explore all {CANONICAL_TOOLS.length} tools<ArrowRight aria-hidden="true" /></Link>
        </div>
        <nav className="home-guide-links" aria-label="Workflow guides">
          <Link to="/docs/analytics" className="home-text-link">Google AI traffic and verified profiles</Link>
          <Link to="/docs/audits" className="home-text-link">Page and indexing audits</Link>
          <Link to="/docs/history" className="home-text-link">Change history</Link>
          <Link to="/docs/credentials" hash="scopes" className="home-text-link">Read and write permissions</Link>
        </nav>
      </section>

      <section aria-labelledby="workflow-heading" className="home-container home-workflow">
        <div className="home-section-heading"><h2 id="workflow-heading">Where credentials and results go</h2></div>
        <div className="home-trust-grid">
          <div><Lock aria-hidden="true" /><h3>Credentials stay local</h3><p>Tokens stay in <code>{TOKEN_DIR}</code> on your machine. This website never runs your queries or collects credentials.</p></div>
          <div><ShieldCheck aria-hidden="true" /><h3>Start with read-only</h3><p>Quick Connect is read-only. Write operations require explicit full access and your own OAuth client or service account.</p></div>
          <div><Eye aria-hidden="true" /><h3>Know where answers go</h3><p>Your MCP client and its AI provider see the tool results used to answer your questions.</p><Link to="/privacy" className="home-text-link">Read the privacy details<ArrowRight aria-hidden="true" className="size-4" /></Link></div>
        </div>
      <div id="install" className="home-install-section">
        <details className="home-install-details">
          <summary><span><Terminal aria-hidden="true" /><span>Install with your AI agent<small>Copy a prompt for Codex, Claude, Cursor, or another agent</small></span></span><ArrowRight aria-hidden="true" className="home-install-arrow" /></summary>
          <div className="home-install-content"><AgentInstall /></div>
        </details>
        <details className="home-install-details">
          <summary><span><Terminal aria-hidden="true" /><span>Set up your local connection<small>Runtime, credentials, client configuration, and verification</small></span></span><ArrowRight aria-hidden="true" className="home-install-arrow" /></summary>
          <div className="home-install-content"><InstallWorkbench id="install-guide" /></div>
        </details>
      </div>
      </section>

      <HomeFaq />

      <section aria-labelledby="close-heading" className="home-container home-close">
        <div className="home-close-band">
          <span className="home-close-mark"><BrandMark className="size-8" /></span>
          <div><h2 id="close-heading">Connect your Google Search Console MCP.</h2><p>Read the guide, connect locally, and start with a question.</p></div>
          <div className="home-close-actions">
            <Button asChild size="lg" className="home-primary"><Link to="/docs">Get started<ArrowRight aria-hidden="true" /></Link></Button>
            <Button asChild size="lg" variant="secondary" className="home-secondary"><a href={MAINTAINER.github} target="_blank" rel="noreferrer"><GitHubIcon className="size-4" />GitHub</a></Button>
          </div>
        </div>
      </section>
    </div>
  );
}

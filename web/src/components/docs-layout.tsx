import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { groupedGuides } from "@/lib/site";

interface SectionLink {
  id: string;
  label: string;
}

const DOC_SECTIONS: Record<string, readonly SectionLink[]> = {
  "/docs": [
    { id: "requirements", label: "Before you start" },
    { id: "install", label: "Install" },
    { id: "connect", label: "Connect your client" },
    { id: "verify", label: "Verify the connection" },
    { id: "properties", label: "Choose properties" },
    { id: "update", label: "Update or reinstall" },
    { id: "next", label: "Next" },
  ],
  "/docs/credentials": [
    { id: "setup-step-1", label: "Answer setup step 1" },
    { id: "quick-connect", label: "Quick Connect" },
    { id: "scopes", label: "Access modes" },
    { id: "oauth", label: "Your OAuth client" },
    { id: "service-account", label: "Service account" },
    { id: "sources", label: "Google references" },
    { id: "next", label: "Next" },
  ],
  "/docs/clients": [
    { id: "connect", label: "Choose your client" },
    { id: "other-clients", label: "Other clients" },
    { id: "verify", label: "Check the connection" },
    { id: "next", label: "More help" },
  ],
  "/docs/commands": [
    { id: "everyday", label: "Common commands" },
    { id: "setup", label: "gsc setup" },
    { id: "access", label: "Change access" },
    { id: "deprecated", label: "Deprecated flags" },
    { id: "server", label: "MCP server" },
    { id: "tools", label: "MCP tools" },
    { id: "audits", label: "On-demand audits" },
    { id: "analytics", label: "Analytics dimensions" },
    { id: "doctor", label: "gsc doctor" },
    { id: "auth", label: "gsc auth" },
    { id: "config", label: "Print configuration" },
    { id: "environment", label: "Environment" },
    { id: "opt-ins", label: "Optional setup actions" },
    { id: "help", label: "Help and version" },
    { id: "next", label: "Next" },
  ],
  "/docs/tools": [{ id: "catalog", label: "Tool catalog" }, { id: "next", label: "Detailed guides" }],
  "/docs/audits": [{ id: "page", label: "Page audit" }, { id: "indexing", label: "Indexing audit" }, { id: "links", label: "Internal links" }, { id: "change", label: "Change impact" }, { id: "migration", label: "Migration audit" }, { id: "limits", label: "Limits and coverage" }, { id: "continuation", label: "Continuation and evidence" }, { id: "next", label: "Related guides" }],
  "/docs/history": [{ id: "enable", label: "Enable history" }, { id: "record", label: "Record" }, { id: "analyze", label: "Analyze" }, { id: "list-delete", label: "List and delete" }, { id: "snapshots", label: "Read snapshots" }, { id: "storage", label: "Storage and privacy" }, { id: "next", label: "Related guides" }],
  "/docs/analytics": [
    { id: "generative-ai", label: "Google AI traffic" },
    { id: "platforms", label: "Verified profiles" },
    { id: "brand", label: "Brand classification" },
    { id: "filter-lists", label: "Country and device lists" },
    { id: "multimodal", label: "Web multimodal performance" },
    { id: "hourly", label: "Hourly data" },
    { id: "appearance", label: "Search appearance" },
    { id: "compact", label: "Compact responses" },
    { id: "report-rules", label: "Report rules" },
    { id: "timeline", label: "Cannibalization timeline" },
    { id: "evidence", label: "Coverage and evidence" },
    { id: "next", label: "Related guides" },
  ],
  "/docs/troubleshooting": [
    { id: "old-version", label: "Client runs an old version" },
    { id: "no-tools", label: "Client shows no tools" },
    { id: "session-mismatch", label: "OAuth session mismatch" },
    { id: "sign-in", label: "Sign-in fails" },
    { id: "property", label: "Property is missing" },
    { id: "google-errors", label: "Google access or API error" },
    { id: "oauth", label: "invalid_grant" },
    { id: "partial", label: "Partial results" },
    { id: "expired", label: "Expired dataset" },
    { id: "writes", label: "Write tool unavailable" },
    { id: "next", label: "Next" },
  ],
  "/docs/uninstall": [
    { id: "client", label: "Remove the client entry" },
    { id: "revoke", label: "Optional Google revocation" },
    { id: "package", label: "Remove the package" },
    { id: "local-data", label: "Optional local data removal" },
    { id: "next", label: "Next" },
  ],
};

const MIN_INDEX_SECTIONS = 4;
const guideOrder = groupedGuides.flatMap((group) => group.links);

function GuideLinks({ close }: { close?: () => void }) {
  return groupedGuides.map(({ heading, links }) => (
    <div key={heading} className="docs-guide-group">
      <p className="docs-nav-label">{heading}</p>
      <ul aria-label={heading}>
        {links.map(({ to, label }) => (
          <li key={to}>
            <Link to={to} activeOptions={{ exact: true, includeSearch: false }}
              onClick={close} className="docs-guide-link">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  ));
}

// Read the actual heading positions after wrapping, font changes and tab switches.
// Read at most once per frame, without moving focus or adding history entries.
function useCurrentSection(sections: readonly SectionLink[]) {
  const [active, setActive] = useState("");
  useEffect(() => {
    if (sections.length < MIN_INDEX_SECTIONS) return;
    const headings = sections.map(({ id }) => document.getElementById(id)).reverse();
    const article = document.getElementById("docs-article")!;
    const header = document.querySelector("header")!;
    const bar = document.querySelector<HTMLElement>(".docs-mobile-nav")!;
    let frame = 0;
    function update() {
      frame = 0;
      const start = header.offsetHeight + bar.offsetHeight;
      const line = start + Math.min(120, (innerHeight - start) * 0.2);
      const last = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
      const current = last ? headings[0] : headings.find(
        (heading) => heading && heading.getBoundingClientRect().top <= line,
      );
      setActive(current?.id ?? sections[0]!.id);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(article);
    observer.observe(bar);
    observer.observe(header);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [sections]);
  return active;
}

export function DocsLayout() {
  const path = useLocation({ select: (location) => location.pathname.replace(/\/+$/, "") });
  const current = guideOrder.findIndex((item) => item.to === path);
  const prev = guideOrder[current - 1];
  const next = current >= 0 ? guideOrder[current + 1] : undefined;
  const sections = DOC_SECTIONS[path] ?? [];
  const hasIndex = sections.length >= MIN_INDEX_SECTIONS;
  const active = useCurrentSection(sections);
  const mobile = useRef<HTMLDivElement>(null);
  const previousPath = useRef(path);

  function closePanels(restoreFocus = false) {
    mobile.current?.querySelectorAll("details[open]").forEach((panel) => {
      panel.removeAttribute("open");
      if (restoreFocus) panel.querySelector("summary")?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    closePanels();
    if (previousPath.current !== path && !location.hash) {
      document.getElementById("docs-article")?.focus({ preventScroll: true });
    }
    previousPath.current = path;
  }, [path]);

  useEffect(() => {
    const header = document.querySelector("header")!;
    const bar = mobile.current!;
    const root = document.documentElement;
    const sizes = new ResizeObserver(() => {
      root.style.setProperty("--header-height", header.offsetHeight + "px");
      root.style.setProperty("--menu-height", bar.offsetHeight + "px");
    });
    sizes.observe(header);
    sizes.observe(bar);
    function dismiss(event: Event) {
      if (!mobile.current?.contains(event.target as Node)) closePanels();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      sizes.disconnect();
      root.style.removeProperty("--header-height");
      root.style.removeProperty("--menu-height");
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, []);

  useEffect(() => {
    // Only scroll the rail itself. scrollIntoView would also move the article.
    for (const nav of document.querySelectorAll<HTMLElement>(".docs-sticky-nav")) {
      const link = nav.querySelector("[aria-current]");
      if (!link || !nav.clientHeight || nav.contains(document.activeElement)) continue;
      const bounds = nav.getBoundingClientRect();
      const rect = link.getBoundingClientRect();
      if (rect.top < bounds.top) nav.scrollTop += rect.top - bounds.top;
      if (rect.bottom > bounds.bottom) nav.scrollTop += rect.bottom - bounds.bottom;
    }
  }, [active, path]);

  const indexLinks = (
    <ul className="docs-index-list">
      {sections.map(({ id, label }) => (
        <li key={id}>
          <a
            href={`#${id}`}
            aria-current={active === id ? "location" : undefined}
            onClick={() => closePanels()}
          >
            {label}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="docs-shell">
      <div className="docs-layout-grid" data-index={hasIndex}>
        <div className="docs-mobile-nav" ref={mobile} onKeyDown={(event) => {
          if (event.key === "Escape") closePanels(true);
        }}>
          <details name="docs-nav" className="docs-mobile-disclosure docs-guide-menu">
            <summary>Guides</summary>
            <nav aria-label="Guide pages">
              <GuideLinks close={() => closePanels()} />
            </nav>
          </details>
          {hasIndex && (
            <details name="docs-nav" className="docs-mobile-disclosure">
              <summary>On this page</summary>
              <nav aria-label="On this page">{indexLinks}</nav>
            </details>
          )}
        </div>

        <aside aria-label="Guide navigation" className="docs-guides">
          {hasIndex && <a className="skip-link docs-index-skip" href="#docs-index">Skip to page index</a>}
          <nav aria-label="Guide pages" className="docs-sticky-nav">
            <GuideLinks />
          </nav>
        </aside>

        {hasIndex && (
          <aside aria-label="Page contents" className="docs-index">
            <nav aria-label="On this page" id="docs-index" tabIndex={-1} className="docs-sticky-nav">
              <p className="docs-nav-label">On this page</p>
              {indexLinks}
            </nav>
          </aside>
        )}

        <div id="docs-article" tabIndex={-1} className="docs-main">
          <Outlet />
          <nav aria-label="Next guide" className="docs-next-guides">
            {prev ? (
              <Link to={prev.to} className="docs-next-guide">
                <span className="docs-next-direction">← Previous</span>
                <span className="docs-next-title">{prev.label}</span>
              </Link>
            ) : <span />}
            {next && (
              <Link to={next.to} className="docs-next-guide docs-next-guide-next">
                <span className="docs-next-direction">Next →</span>
                <span className="docs-next-title">{next.label}</span>
              </Link>
            )}
          </nav>
        </div>
      </div>
    </div>
  );
}

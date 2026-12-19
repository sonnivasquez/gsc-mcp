import { ArrowRight } from "lucide-react";
import { DEMO } from "@/lib/product-demo";

const transcript = [
  [
    "0:00",
    "With Node.js 22 or later, run npm install -g @sonnivasquez/gsc-mcp and check gsc --version. This recording uses 1.3.2.",
  ],
  [
    "0:09",
    "Preview Desktop with gsc setup --client desktop --auth shared --access readonly --site sc-domain:example.com --dry-run --yes --verbose. The preview skips sign-in and configuration changes.",
  ],
  [
    "0:18",
    "Check the proposed gsc entry. GSC_ACCESS_MODE should be readonly and GSC_SITE_URLS should include only the property you selected.",
  ],
  ["0:27", "For Claude Code, replace desktop with code. The preview shows claude mcp add with user scope."],
  [
    "0:36",
    "To connect, run gsc setup --client desktop --auth shared --access readonly or use --client code. Sign in with Google, select your own property, approve the change and restart Claude.",
  ],
  [
    "0:45",
    "Run gsc doctor and gsc auth status --online in the terminal. In Claude Code, check for gsc with claude mcp list.",
  ],
  [
    "0:54",
    "Ask Claude to inspect a URL on your property, report the last crawl and indexing status, and compare the declared canonical with Google’s selection. Skip submission.",
  ],
  [
    "1:03",
    "In the anonymized inspection, Googlebot Smartphone fetched the page successfully at 22:59 UTC on December 18, 2026. Crawling and indexing were allowed. Google indexed the page and chose the declared canonical. Check whether the crawl happened after your last change.",
  ],
];

export function ProductDemo() {
  return (
    <section
      id="demo"
      aria-labelledby="demo-heading"
      className="home-container grid scroll-mt-24 items-center gap-7 border-t border-line py-12 lg:grid-cols-[2fr_3fr] lg:gap-14 lg:py-16"
    >
      <div className="home-section-heading">
        <h2 id="demo-heading">{DEMO.name}</h2>
        <p>{DEMO.description}</p>
        <div className="mt-4 flex flex-col items-start">
          <a href="/guides/google-search-console-claude" className="home-text-link">
            Connect Search Console to Claude <ArrowRight aria-hidden="true" size={16} />
          </a>
          <a href="/guides/google-search-console-mcp-comparison" className="home-text-link">
            Compare six MCP servers <ArrowRight aria-hidden="true" size={16} />
          </a>
        </div>
      </div>
      <div className="min-w-0">
        <video
          aria-labelledby="demo-heading"
          controls
          playsInline
          preload="none"
          poster={DEMO.poster}
          width="1280"
          height="720"
          className="w-full rounded-xl border border-line"
        >
          <source src={DEMO.video} type="video/mp4" />
          <track kind="captions" label="English" srcLang="en" src="/guides/walkthrough.vtt" />
          <a href={DEMO.video}>Download the demo</a>
        </video>
        <details className="mt-3 text-sm text-ink-soft">
          <summary className="cursor-pointer py-2">Read the transcript · 1:12 · Silent video</summary>
          <ol className="space-y-3 pt-2 leading-relaxed">
            {transcript.map(([time, text]) => (
              <li key={time} className="flex gap-4">
                <span className="font-mono text-cobalt-deep">{time}</span>
                {text}
              </li>
            ))}
          </ol>
        </details>
      </div>
    </section>
  );
}

import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { H2, Lead, TopicLinks } from "@/components/doc";
import { pageHead } from "@/lib/site";
import { CANONICAL_TOOLS } from "@/lib/tools";

export const Route = createFileRoute("/docs/tools")({
  head: () => pageHead({
    path: "/docs/tools",
    title: "MCP tools reference | gsc-mcp",
    description: "Explore the complete Google Search Console MCP tool catalog and access requirements.",
  }),
  component: ToolsPage,
});

function ToolsPage() {
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/);
  const tools = CANONICAL_TOOLS.filter(({ name, kind, description }) => {
    const text = [name, kind, description].join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  });

  return (
    <article>
      <h1>MCP tools reference</h1>
      <Lead>Call these {CANONICAL_TOOLS.length} tools through your MCP client. For terminal commands, see the <a href="/docs/commands" className="text-cobalt-deep underline">CLI reference</a>.</Lead>
      <H2 id="catalog">Tool catalog</H2>
      <p className="mt-3 leading-relaxed text-ink-soft">
        Kind describes the main operation. Local tools such as change impact can still query Google.
        Capabilities works offline. Fetch tools request authorized site resources.
        Write tools require full access and explicit invocation. Indexing API notifications have restricted eligibility.
      </p>
      <div className="tool-filter">
        <label htmlFor="filter-tools">Filter by tool, kind or task</label>
        <span role="status">{tools.length} of {CANONICAL_TOOLS.length}</span>
        <input id="filter-tools" type="search" placeholder="Try page audit, sitemap or write"
          value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {tools.length ? (
        <table className="tool-catalog" role="table">
          <caption className="sr-only">MCP tools by name, kind and purpose</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">Tool</th>
              <th role="columnheader" scope="col">Kind</th>
              <th role="columnheader" scope="col">Purpose</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {tools.map((tool) => (
              <tr role="row" key={tool.name}>
                <th role="rowheader" scope="row">{tool.name}</th>
                <td role="cell">{tool.kind}</td>
                <td role="cell">{tool.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No matching tools. <button type="button" className="min-h-11 text-cobalt-deep underline"
          onClick={() => { setQuery(""); document.getElementById("filter-tools")?.focus(); }}>
          Clear filter
        </button></p>
      )}
      <H2 id="next">Detailed guides</H2>
      <TopicLinks items={[
        { to: "/docs/audits", label: "Run an on-demand audit" },
        { to: "/docs/analytics", label: "Query analytics and timelines" },
        { to: "/docs/history", label: "Manage change history" },
        { to: "/docs/commands", label: "CLI commands" },
      ]} />
    </article>
  );
}

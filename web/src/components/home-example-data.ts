export const HERO_EXAMPLE = {
  id: "traffic", label: "Performance",
  client: "Codex", clientKind: "codex", tool: "gsc_compare_periods",
  prompt: "Compare the last 28 days with the previous period for sc-domain:example.com.",
  answer: "Clicks rose by 2,340 (+22.9%). Impressions grew 16.6% and CTR went from 4.85% to 5.11%.",
  columns: ["Metric", "Current", "Previous", "Change"],
  rows: [["Clicks", "12,540", "10,200", "+22.9%"], ["Impressions", "245,231", "210,400", "+16.6%"], ["CTR", "5.11%", "4.85%", "+0.26 pp"]],
} as const;

export const HOME_EXAMPLES = [
  {
    id: "indexing", label: "URL inspection",
    tool: "gsc_inspect_urls",
    columns: ["Field", "Reported value"],
    rows: [["URL", "https://example.com/guide"], ["Verdict", "PASS"], ["Coverage", "Submitted and indexed"], ["Canonical", "https://example.com/guide"]],
  },
  {
    id: "opportunities", label: "Queries & pages",
    tool: "gsc_search_analytics",
    columns: ["Query", "Clicks", "Impressions", "CTR", "Position"],
    rows: [["seo checklist", "124", "8,420", "1.5%", "8.2"], ["technical seo", "86", "6,150", "1.4%", "11.4"], ["indexing guide", "57", "3,800", "1.5%", "9.6"], ["search analytics", "42", "2,910", "1.4%", "12.3"]],
  },
  {
    id: "traffic", label: "Clicks by page", tool: "gsc_compare_periods",
    columns: ["Page", "Last 28 days", "Prior 28 days", "Change"],
    rows: [["/guide", "5,840", "4,420", "+1,420"], ["/tools", "3,460", "2,800", "+660"], ["/blog", "3,240", "2,980", "+260"]],
  },
  {
    id: "reporting", label: "Reporting",
    tool: "gsc_generate_report",
    columns: ["Report section", "Contents"],
    rows: [["Summary", "Total clicks and impressions"], ["Movers", "Click changes by page"], ["Opportunities", "Search terms to review"], ["Limitations", "Data coverage and position averages"]],
  },
  {
    id: "sitemaps", label: "Sitemaps",
    tool: "gsc_list_sitemaps",
    columns: ["Sitemap", "Errors", "Warnings"],
    rows: [["/sitemap.xml", "0", "0"], ["/sitemap-posts.xml", "0", "1"], ["/sitemap-pages.xml", "0", "0"]],
  },
  {
    id: "automation", label: "Automation · full access",
    tool: "gsc_submit_sitemap",
    columns: ["Field", "Sample response"],
    rows: [["siteUrl", "sc-domain:example.com"], ["sitemapUrl", "https://example.com/sitemap.xml"], ["success", "true"], ["error", "null"]],
  },
] as const;

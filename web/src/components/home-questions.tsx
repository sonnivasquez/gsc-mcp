import { Link } from "@tanstack/react-router";
import { ArrowDown, ChevronDown } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { HOME_EXAMPLES } from "@/components/home-example-data";
import { ExampleResult } from "@/components/home-use-cases";
import { EXAMPLE_DOMAIN_PROPERTY, EXAMPLE_URL_PROPERTY } from "@/lib/site";

const CASES = {
  indexing: {
    title: "URL inspection",
    question: "Is this page indexed?",
    answer: "Google reports that /guide is indexed. The canonical URL matches the page we checked.",
    note: "Inspection shows the last reported state. It doesn’t request indexing.",
    prompt: `For ${EXAMPLE_DOMAIN_PROPERTY}, check whether ${EXAMPLE_URL_PROPERTY}guide is indexed, report its coverage state, and list the sitemaps that include it. Replace the example property and URL with your own.`,
  },
  opportunities: {
    title: "Search opportunities",
    question: "Which queries get impressions but few clicks?",
    answer: "“seo checklist” appeared 8,420 times and earned 124 clicks. Start by reviewing the page title and snippet.",
    note: "Position is an impression-weighted average across searches.",
    prompt: `For ${EXAMPLE_DOMAIN_PROPERTY} over the last 28 days, find queries with high impressions but low click-through rates sitting around positions 5 to 20. Show clicks, impressions, click-through rate, and position for each row, plus the coverage behind it. Replace the example property with your exact Search Console property.`,
  },
  traffic: {
    title: "Traffic comparison",
    question: "Which pages gained the most clicks?",
    answer: "The site gained 2,340 clicks in 28 days. The guide accounted for 1,420 of them.",
    note: "Compare equal periods. An overlapping Google update alone can’t explain a change.",
    prompt: `For ${EXAMPLE_DOMAIN_PROPERTY}, compare clicks and impressions for the last 28 days against the previous 28 days, split by page and query. Show totals, the timeline, and the coverage each answer is based on. If a confirmed Google update overlaps the window, note it as timing only, never as the cause. Replace the example property with your exact Search Console property.`,
  },
  reporting: {
    title: "Weekly reports",
    question: "What changed this week?",
    answer: "See which pages gained or lost clicks this week, along with traffic totals and search opportunities.",
    note: "The prompt returns the report in the conversation without saving a file.",
    prompt: `For ${EXAMPLE_DOMAIN_PROPERTY}, generate a Markdown report for the last 7 days. Include total clicks and impressions, changes in clicks by page compared with the previous 7 days, search opportunities, and coverage limitations. Return the report without saving a file. Replace the example property with your exact Search Console property.`,
  },
  sitemaps: {
    title: "Sitemap checks",
    question: "Which sitemap needs attention?",
    answer: "Google reported one warning for /sitemap-posts.xml. The other two sitemaps have no errors or warnings.",
    note: "Listing sitemaps is read-only. A listed URL may still be missing from the index.",
    prompt: `For ${EXAMPLE_DOMAIN_PROPERTY}, list the registered sitemaps and their reported errors and warnings. Keep this read-only: do not submit or change anything. Replace the example property with your exact Search Console property.`,
  },
  automation: {
    title: "Sitemap submission",
    question: "Can my agent submit an updated sitemap?",
    answer: "Yes, if your connection allows writes and you have permission for the property. This prompt asks your agent to wait for your confirmation.",
    note: "A successful submission doesn’t guarantee that Google will crawl or index the URLs.",
    prompt: `For ${EXAMPLE_DOMAIN_PROPERTY}, preview the submission of https://example.com/sitemap.xml. Check that writes are enabled and I have permission for the property. Wait for my explicit confirmation before submitting. Replace the example property and sitemap with your own.`,
  },
} satisfies Record<(typeof HOME_EXAMPLES)[number]["id"], {
  title: string;
  question: string;
  answer: string;
  note: string;
  prompt: string;
}>;

export function HomeUseCases() {
  return (
    <section id="use-cases" className="home-container home-question-section" aria-labelledby="use-cases-title">
      <div className="home-section-heading" id="questions">
        <h2 id="use-cases-title">What can you ask Search Console?</h2>
        <p>These examples use sample data. Replace example.com with your property before running a prompt.</p>
      </div>
      <nav className="home-case-links" aria-label="Jump to a Search Console example">
        {HOME_EXAMPLES.map(({ id }) => (
          <a key={id} className="home-text-link" href={`#case-${id}`}>
            {CASES[id].title}<ArrowDown aria-hidden="true" className="size-3.5" />
          </a>
        ))}
      </nav>
      {HOME_EXAMPLES.map((example) => {
        const { id } = example;
        const task = CASES[id];
        return (
          <article key={id} id={`case-${id}`} tabIndex={-1} className="home-case" aria-labelledby={`case-heading-${id}`}>
            <div className="home-case-copy">
              <p className="home-case-title">{task.title}</p>
              <h3 id={`case-heading-${id}`}>{task.question}</h3>
              <p>{task.answer}</p>
              <div className="home-case-actions">
                <CopyButton
                  text={task.prompt}
                  label={`Copy prompt for ${task.title.toLowerCase()}`}
                  idleText="Copy prompt"
                  targetId={`prompt-${id}`}
                />
                <details>
                  <summary>View prompt <ChevronDown aria-hidden="true" className="size-4" /></summary>
                  <p id={`prompt-${id}`} tabIndex={-1}>{task.prompt}</p>
                </details>
              </div>
            </div>
            <figure className="home-conversation home-case-result">
              <ExampleResult example={example} />
              <figcaption>
                {task.note}{" "}
                {id === "automation" && (
                  <Link to="/docs/credentials" hash="scopes" className="text-cobalt underline underline-offset-4">
                    Check write permissions
                  </Link>
                )}
              </figcaption>
            </figure>
          </article>
        );
      })}
    </section>
  );
}

import type { ReactNode } from "react";
import { MAINTAINER, pageHead, siteCanonical, type PageHeadInput } from "@/lib/site";

const author = {
  "@type": "Person",
  name: MAINTAINER.name,
  url: `${MAINTAINER.site}/sobre-mi/`,
  jobTitle: "SEO Chapter Lead",
  worksFor: { "@type": "Organization", name: "Attach" },
  description:
    "Sonni Vasquez created and maintains GSC MCP, the open-source server that connects Google Search Console to AI assistants. His technical SEO work in Lima, Peru, includes diagnosing crawl and indexing issues and measuring how site changes affect search traffic.",
} as const;

type GuideInfo = PageHeadInput & { heading: string; reviewed: string };

export function guideHead(info: GuideInfo) {
  const url = siteCanonical(info.path);
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: info.heading,
        description: info.description,
        mainEntityOfPage: url,
        dateModified: info.reviewed,
        author,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "GSC MCP", item: siteCanonical("/") },
          { "@type": "ListItem", position: 2, name: info.heading, item: url },
        ],
      },
    ],
  };
  return {
    ...pageHead(info),
    scripts: [{ type: "application/ld+json", children: JSON.stringify(data).replace(/</g, "\\u003c") }],
  };
}

export function Guide({
  info,
  summary,
  intro,
  sections,
}: {
  info: GuideInfo;
  summary: string;
  intro: readonly [string, string, ...string[]];
  sections: { id: string; title: string; content: ReactNode }[];
}) {
  return (
    <article className="home-container pb-20 pt-10 md:pt-16 [&_a]:text-cobalt-deep [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-cobalt">
      <header className="max-w-4xl">
        <h1 className="text-balance text-4xl font-semibold tracking-tight md:text-6xl">{info.heading}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-relaxed text-ink-soft">{summary}</p>
        <p className="mt-5 text-sm text-ink-soft">
          By{" "}
          <a href={author.url} rel="author">
            {author.name}
          </a>{" "}
          · Reviewed{" "}
          <time dateTime={info.reviewed}>
            {new Date(info.reviewed).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
              timeZone: "UTC",
            })}
          </time>
        </p>
      </header>
      <div className="mt-9 grid items-start gap-8 border-t border-line pt-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14">
        <nav aria-label="On this page" className="lg:sticky lg:top-24">
          <p className="mb-3 font-semibold">On this page</p>
          <ol className="flex flex-wrap gap-x-5 gap-y-3 text-sm lg:flex-col">
            {sections.map(({ id, title }) => (
              <li key={id}>
                <a href={`#${id}`}>{title}</a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="min-w-0 space-y-12 [overflow-wrap:anywhere]">
          <div className="max-w-[72ch] space-y-4 text-base leading-7 text-ink-soft">
            {intro.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          {sections.map(({ id, title, content }) => (
            <section
              key={id}
              aria-labelledby={id}
              className="space-y-4 text-base leading-7 text-ink-soft [&_h3]:font-semibold [&_h3]:text-ink [&_p]:max-w-[72ch]"
            >
              <h2 id={id} className="scroll-mt-24 text-2xl font-semibold tracking-tight text-ink md:text-3xl">
                {title}
              </h2>
              {content}
            </section>
          ))}
          <footer
            aria-labelledby="guide-author"
            className="space-y-3 border-t border-line pt-8 text-base leading-7 text-ink-soft"
          >
            <h2 id="guide-author" className="text-2xl font-semibold tracking-tight text-ink">
              About{" "}
              <a href={author.url} rel="author">
                {author.name}
              </a>
            </h2>
            <p className="font-medium text-ink">
              {author.jobTitle} at {author.worksFor.name}
            </p>
            <p className="max-w-[72ch]">{author.description}</p>
            <a className="inline-block py-2" href={MAINTAINER.site}>
              Visit sonnivasquez.com
            </a>
          </footer>
        </div>
      </div>
    </article>
  );
}

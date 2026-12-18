import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, GitBranch } from "lucide-react";
import releases from "@/data/releases.json";
import { MAINTAINER, PKG_NAME, PKG_VERSION, pageHead } from "@/lib/site";

export const Route = createFileRoute("/changelog")({
  head: () => pageHead({
    path: "/changelog",
    title: "GSC MCP changelog | Google Search Console MCP release notes",
    description: "See what changed in each GSC MCP release, from new Search Console reports and audit tools to fixes for sign-in and missing data.",
  }),
  component: ChangelogPage,
});

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
});
const linkStyle = "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-cobalt-deep underline-offset-4 hover:underline";

function ChangelogPage() {
  return (
    <div className="mx-auto max-w-5xl [overflow-wrap:anywhere] px-5 py-10 sm:px-8 sm:py-16">
      <div className="border-b border-line pb-7 sm:pb-10">
        <p className="flex items-center gap-2 font-mono text-xs tracking-[0.14em] text-cobalt-deep">
          <GitBranch className="size-4" aria-hidden="true" /> GSC MCP
        </p>
        <h1 className="mt-3 font-display text-[length:var(--ds-type-page)] leading-tight font-semibold tracking-[-0.035em]">
          Changelog
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-ink-soft">
          New features, fixes and updates to the Google Search Console MCP server.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-7">
          <Link to="/docs" hash="update" className={linkStyle}>
            How to update <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <a href={`${MAINTAINER.github}/blob/main/CHANGELOG.md`} className={linkStyle}>
            Full release notes <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </div>

      <ol aria-label="Releases, newest first" className="divide-y divide-line">
        {releases.map(({ version, date, github, title, changes }) => {
          const id = `v${version}`;
          const latest = version === PKG_VERSION;
          return (
            <li key={version}>
              <article id={id} aria-labelledby={`${id}-heading`} className="grid scroll-mt-24 gap-3 py-8 sm:grid-cols-[12rem_1fr] sm:gap-8 sm:py-10">
                <div>
                  <div className="flex items-center gap-3">
                    <a href={`#${id}`} aria-label={`Link to version ${version}`}
                      className="font-mono text-xl font-medium text-ink underline-offset-4 hover:text-cobalt-deep hover:underline">
                      {id}
                    </a>
                    {latest && <span className="rounded-sm bg-cobalt-wash px-2 py-1 text-xs font-medium text-cobalt-deep">Latest</span>}
                  </div>
                  <time dateTime={date} className="mt-1.5 block text-sm text-ink-faint">
                    {dateFormat.format(new Date(date))}
                  </time>
                </div>
                <div className="min-w-0">
                  <h2 id={`${id}-heading`} className="text-xl leading-snug font-semibold tracking-tight text-balance sm:text-2xl">
                    <span className="sr-only">{id} </span>{title}
                  </h2>
                  <ul className="mt-4 list-disc space-y-2.5 pl-5 leading-relaxed text-ink-soft marker:text-cobalt">
                    {changes.map((change) => <li key={change} className="pl-1">{change}</li>)}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-x-6">
                    {github && (
                      <a href={`${MAINTAINER.github}/releases/tag/${id}`} className={linkStyle}>
                        GitHub release<span className="sr-only"> {id}</span>
                        <ArrowUpRight className="size-4" aria-hidden="true" />
                      </a>
                    )}
                    <a href={`https://www.npmjs.com/package/${PKG_NAME}/v/${version}`} className={linkStyle}>
                      npm<span className="sr-only"> {id}</span>
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

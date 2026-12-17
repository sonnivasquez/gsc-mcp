import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import {
  CHANGELOG_LINK,
  DOC_NAV,
  GUIDE_GROUPS,
  HOME_SECTIONS,
  LEGAL_LINKS,
  MAINTAINER,
  PKG_VERSION,
} from "@/lib/site";

const guideGroups = GUIDE_GROUPS.map((heading) => ({
  heading,
  links: DOC_NAV.filter((item) => item.footerGroup === heading),
}));

export function SiteFooter() {
  return (
    <footer data-site-chrome="footer" className="home-container site-footer border-t border-line">
      <div className="site-footer-main">
        <div>
          <div className="flex flex-wrap items-center gap-x-3">
            <Link to="/" className="flex min-h-11 items-center gap-2 text-base font-semibold tracking-tight">
              <BrandMark className="size-[25px] text-cobalt" />
              GSC MCP
            </Link>
            <span className="font-mono text-xs text-ink-faint">v{PKG_VERSION}</span>
          </div>
          <p className="mt-2 text-sm text-ink-soft">Search Console, inside your AI workflow.</p>
          <p className="text-xs text-ink-faint">
            Maintained by{" "}
            <a href={MAINTAINER.site} target="_blank" rel="noreferrer" className="site-nav-link">
              {MAINTAINER.name}
            </a>
          </p>
        </div>
        <nav aria-label="Footer" className="site-footer-nav">
          <div>
            <h2>Product</h2>
            <ul>
              {HOME_SECTIONS.map(({ href, label }) => (
                <li key={href}>
                  <a href={href} className="site-nav-link">{label}</a>
                </li>
              ))}
              <li>
                <Link to={CHANGELOG_LINK.to} className="site-nav-link">{CHANGELOG_LINK.label}</Link>
              </li>
              <li>
                <a href={MAINTAINER.github} target="_blank" rel="noreferrer" className="site-nav-link gap-1">
                  GitHub <ArrowUpRight aria-hidden="true" className="size-4" />
                </a>
              </li>
            </ul>
          </div>
          {guideGroups.map(({ heading, links }) => (
            <div key={heading}>
              <h2>{heading}</h2>
              <ul>
                {links.map(({ to, label }) => (
                  <li key={to}>
                    <Link to={to} activeOptions={{ exact: true }} className="site-nav-link">
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="site-footer-utility">
        <p>© {MAINTAINER.name} · Apache-2.0</p>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-6">
          {LEGAL_LINKS.map(({ to, label }) => (
            <Link key={to} to={to} className="site-nav-link">{label}</Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

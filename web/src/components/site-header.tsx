import { Link } from "@tanstack/react-router";
import { ArrowRight, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { GitHubIcon } from "@/components/github-icon";
import { CHANGELOG_LINK, HOME_SECTIONS, LEGAL_LINKS, MAINTAINER } from "@/lib/site";

const PRIMARY_LINKS = [{ to: "/docs", label: "Docs" }, CHANGELOG_LINK] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  function closeMenu() {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!navRef.current?.contains(event.target as Node)) closeMenu();
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  return (
    <header data-site-chrome="header" className="sticky top-0 z-50 border-b border-line bg-paper">
      <nav
        ref={navRef}
        aria-label="Primary"
        className="home-container site-header-bar"
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            closeMenu();
            toggleRef.current?.focus();
          }
        }}
      >
        <Link
          to="/"
          onClick={closeMenu}
          className="flex min-h-11 items-center gap-2 text-base font-semibold tracking-tight text-ink"
        >
          <BrandMark className="size-7 shrink-0 text-cobalt" />
          <span>GSC MCP</span>
        </Link>
        <button
          type="button"
          ref={toggleRef}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="primary-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          className="site-header-toggle ml-auto flex size-11 shrink-0 items-center justify-center rounded-md text-ink hover:bg-cobalt-wash"
        >
          {open ? (
            <X aria-hidden="true" className="size-5" />
          ) : (
            <Menu aria-hidden="true" className="size-5" />
          )}
        </button>

        <div id="primary-menu" className="site-header-menu">
          <div className="home-container site-header-links">
            {HOME_SECTIONS.map(({ href, label }) => (
              <a key={href} href={href} className="site-nav-link" onClick={closeMenu}>
                {label}
              </a>
            ))}
            {PRIMARY_LINKS.map(({ to, label }) => (
              <Link key={to} to={to} className="site-nav-link" onClick={closeMenu}>
                {label}
              </Link>
            ))}
            {LEGAL_LINKS.map(({ to, label }) => (
              <Link key={to} to={to} className="site-nav-link site-header-legal" onClick={closeMenu}>
                {label}
              </Link>
            ))}
            <a
              href={MAINTAINER.github}
              target="_blank"
              rel="noreferrer"
              className="site-header-github"
              onClick={closeMenu}
            >
              <GitHubIcon className="size-4" />
              GitHub
            </a>
            <a href="/docs" className="site-header-start font-semibold transition-colors" onClick={closeMenu}>
              Get started
              <ArrowRight aria-hidden="true" className="size-4" />
            </a>
          </div>
        </div>
      </nav>
    </header>
  );
}

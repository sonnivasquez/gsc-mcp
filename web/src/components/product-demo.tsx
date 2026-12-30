import { ArrowRight, VolumeX } from "lucide-react";
import { DEMO } from "@/lib/product-demo";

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
      <figure className="min-w-0">
        <video
          aria-labelledby="demo-heading"
          aria-describedby="demo-caption"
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
        <figcaption id="demo-caption" className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
          <VolumeX aria-hidden="true" size={16} />
          {DEMO.durationSeconds} seconds · No audio
        </figcaption>
      </figure>
    </section>
  );
}

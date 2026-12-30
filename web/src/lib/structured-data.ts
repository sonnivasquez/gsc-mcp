import { DEMO } from "@/lib/product-demo";
import { FAQS } from "@/components/home-faq";
import { MAINTAINER, PKG_NAME, SITE_NAME, SITE_ORIGIN, siteOgImage } from "@/lib/site";

/**
 * Homepage JSON-LD links the application to the walkthrough in the same graph.
 *
 * Two independent blocks rather than one @graph: the FAQPage entity is
 * validated by a different Google pipeline than the product entity, and
 * keeping them apart means a FAQ edit cannot invalidate the rich result
 * for the product.
 *
 * The FAQ questions and answers come from the same FAQS array the page
 * renders, so the markup can never claim an answer the visitor cannot read.
 * Google treats that mismatch as a manual-action risk.
 */
export function homeStructuredData(description: string): Record<string, unknown>[] {
  const videoId = `${SITE_ORIGIN}/#demo`;
  return [
    {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebSite",
          name: SITE_NAME,
          url: SITE_ORIGIN,
        },
        {
          "@type": "VideoObject",
          "@id": videoId,
          inLanguage: "en",
          isAccessibleForFree: true,
          name: DEMO.name,
          description: DEMO.description,
          thumbnailUrl: SITE_ORIGIN + DEMO.poster,
          contentUrl: SITE_ORIGIN + DEMO.video,
          duration: `PT${DEMO.durationSeconds}S`,
          uploadDate: DEMO.uploadDate,
        },
        {
          "@type": "SoftwareApplication",
          video: { "@id": videoId },
          name: SITE_NAME,
          applicationCategory: "DeveloperApplication",
          operatingSystem: "macOS, Linux, Windows",
          offers: {
            "@type": "Offer",
            price: 0,
            priceCurrency: "USD",
          },
          url: SITE_ORIGIN,
          image: siteOgImage(),
          description,
          author: {
            "@type": "Person",
            name: MAINTAINER.name,
            url: MAINTAINER.site,
          },
          isAccessibleForFree: true,
          license: `https://www.apache.org/licenses/LICENSE-2.0`,
          softwareRequirements: `${PKG_NAME} running on Bun >= 1 or Node >= 22`,
        },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQS.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answerText,
        },
      })),
    },
  ];
}

/** Serialize JSON-LD for a <script type="application/ld+json"> tag. */
export function toJsonLd(data: unknown): string {
  return JSON.stringify(data);
}

import assert from "node:assert/strict";
import test from "node:test";

const { imagePageAudit } = await import("../dist/tools/image-page-audit.js");
const { setInstanceAllowlist, isPageUrlAllowedByAllowlist } = await import("../dist/profiles.js");
const { isPrivateLiteral, assertPublicUrl, guardedFetch } = await import("../dist/fetch-guard.js");

const publicResolveHost = async () => ["93.184.216.34"];

test("imagePageAudit audits one synthetic page with maxImagesPerPage=0 and no image fetch", async () => {
  const pageUrl = "https://example.com/page";
  const html = [
    "<!doctype html><html><head>",
    '<meta name="robots" content="max-image-preview:large">',
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","primaryImageOfPage":{"@type":"ImageObject","url":"https://example.com/img1.jpg"}}</script>',
    "</head><body>",
    '<img src="https://example.com/img1.jpg" alt="A descriptive alt for testing" width="800" height="600" srcset="https://example.com/img1.jpg 800w">',
    '<img src="https://example.com/img2.jpg" alt=\"\">',
    "</body></html>",
  ].join("");
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === pageUrl) {
      return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
    }
    throw new Error(`unexpected remote fetch: ${String(url)}`);
  };
  // Stub DNS so this test performs zero real network (fetch is mocked
  // but the fetch guard would otherwise resolve example.com via DNS).
  const out = await imagePageAudit([pageUrl], true, 0, 20, { resolveHost: publicResolveHost, fetchImpl });
  assert.equal(out.audits.length, 1);
  const audit = out.audits[0];
  assert.equal(audit.status, "ok");
  assert.equal(audit.http_status, 200);
  assert.equal(audit.page_checks.content_images, 2);
  assert.equal(audit.page_checks.images_fetched, 0);
  assert.equal(audit.images.length, 2);
  for (const img of audit.images) {
    assert.equal(img.fetched, false);
    assert.equal(img.bytes, null);
  }
  assert.deepEqual(calls, [pageUrl]);
  assert.ok(!calls.some((u) => u.endsWith(".jpg")));
  assert.equal(out.overall.pages_audited, 1);
  assert.equal(out.overall.pages_failed, 0);
});

test("allowlist set passes member page and rejects non-member with zero fetches", async () => {
  const pageUrl = "https://example.com/page";
  const html = "<!doctype html><html><head></head><body><img src=\"https://example.com/a.jpg\" alt=\"A descriptive alt for testing\" width=\"800\" height=\"600\"></body></html>";
  setInstanceAllowlist(["https://example.com/"]);
  try {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      if (String(url) === pageUrl) {
        return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
      }
      throw new Error(`unexpected remote fetch: ${String(url)}`);
    };
    const out = await imagePageAudit([pageUrl], true, 0, 20, { resolveHost: publicResolveHost, fetchImpl });
    assert.equal(out.audits[0].status, "ok");
    assert.deepEqual(calls, [pageUrl]);

    calls.length = 0;
    await assert.rejects(
      imagePageAudit(["https://evil.com/"], true, 0, 20, { resolveHost: publicResolveHost, fetchImpl }),
      /PROPERTY_NOT_ALLOWED/
    );
    assert.equal(calls.length, 0);
  } finally {
    setInstanceAllowlist(null);
  }
});

test("literal private page URL fails closed without a fetch call", async () => {
  setInstanceAllowlist(null);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    throw new Error(`unexpected remote fetch: ${String(url)}`);
  };
  try {
    assert.equal(isPrivateLiteral("127.0.0.1"), true);
    const out = await imagePageAudit(["http://127.0.0.1/"], true, 0, 20, { resolveHost: publicResolveHost, fetchImpl });
    assert.equal(out.audits[0].status, "fetch_failed");
    assert.equal(calls.length, 0);
  } finally {
    setInstanceAllowlist(null);
  }
});

test("redirect from an allowed page to a non-member host is blocked", async () => {
  const pageUrl = "https://example.com/redirect";
  const evilUrl = "https://evil.com/";
  setInstanceAllowlist(["https://example.com/"]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === pageUrl) {
      return new Response("", { status: 301, headers: { Location: evilUrl } });
    }
    throw new Error(`redirect escape fetched: ${String(url)}`);
  };
  try {
    const out = await imagePageAudit([pageUrl], true, 0, 20, { resolveHost: publicResolveHost, fetchImpl });
    assert.equal(out.audits[0].status, "fetch_failed");
    assert.deepEqual(calls, [pageUrl]);
    assert.ok(!calls.includes(evilUrl));
  } finally {
    setInstanceAllowlist(null);
  }
});

test("CDN image on an allowed page is fetched with public-host policy only", async () => {
  const pageUrl = "https://example.com/page";
  const imgUrl = "https://cdn.example.net/i.jpg";
  const html = `<!doctype html><html><head></head><body><img src="${imgUrl}" alt="A descriptive alt for testing" width="800" height="600"></body></html>`;
  setInstanceAllowlist(["https://example.com/"]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === pageUrl) {
      return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
    }
    if (String(url) === imgUrl) {
      return new Response("fake-image-bytes", { status: 200, headers: { "Content-Type": "image/jpeg" } });
    }
    throw new Error(`unexpected remote fetch: ${String(url)}`);
  };
  try {
    const out = await imagePageAudit([pageUrl], false, 12, 20, { resolveHost: publicResolveHost, fetchImpl });
    assert.equal(out.audits[0].status, "ok");
    const finding = out.audits[0].images.find((i) => i.src === imgUrl);
    assert.ok(finding);
    assert.equal(finding.fetched, true);
    assert.ok(typeof finding.bytes === "number" && finding.bytes > 0);
    assert.ok(!finding.issues.includes("image fetch blocked by fetch policy"));
    assert.deepEqual(calls, [pageUrl, imgUrl]);
  } finally {
    setInstanceAllowlist(null);
  }
});
test("oversized page body without Content-Length fails without fetching images", async () => {
  const bigUrl = "https://example.com/large";
  const smallUrl = "https://example.com/small";
  const smallHtml = '<!doctype html><html><head></head><body><img src="https://example.com/a.jpg" alt="A descriptive alt" width="800" height="600"></body></html>';
  let imageCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url) === bigUrl) {
      const chunk = new Uint8Array(256 * 1024);
      let emitted = 0;
      const stream = new ReadableStream({
        pull(c) {
          if (emitted >= 9) { c.close(); return; }
          emitted++;
          c.enqueue(chunk);
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/html" } });
    }
    if (String(url) === smallUrl) return new Response(smallHtml, { status: 200, headers: { "Content-Type": "text/html" } });
    imageCalls++;
    throw new Error(`unexpected image fetch: ${String(url)}`);
  };
  const out = await imagePageAudit([bigUrl, smallUrl], false, 0, 20, { allowlistOverride: ["https://example.com/"], resolveHost: publicResolveHost, fetchImpl });
  assert.deepEqual(out.audits.map((a) => a.status), ["fetch_failed", "ok"]);
  assert.equal(imageCalls, 0);
});

test("oversized image body stays unfetched and cancels the stream", async () => {
  const pageUrl = "https://example.com/page";
  const imgUrl = "https://cdn.example.net/big.jpg";
  const html = `<!doctype html><html><head></head><body><img src="${imgUrl}" alt="A descriptive alt for testing" width="800" height="600"></body></html>`;
  let consumed = 0;
  let cancelled = false;
  const fetchImpl = async (url) => {
    if (String(url) === pageUrl) return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
    if (String(url) === imgUrl) {
      const chunk = new Uint8Array(1024 * 1024);
      let emitted = 0;
      const stream = new ReadableStream({
        pull(c) {
          if (emitted >= 25) { c.close(); return; }
          emitted++;
          consumed++;
          c.enqueue(chunk);
        },
        cancel() { cancelled = true; },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "image/jpeg" } });
    }
    throw new Error(`unexpected fetch: ${String(url)}`);
  };
  const out = await imagePageAudit([pageUrl], false, 12, 20, { allowlistOverride: ["https://example.com/"], resolveHost: publicResolveHost, fetchImpl });
  assert.equal(out.audits[0].status, "ok");
  const finding = out.audits[0].images.find((i) => i.src === imgUrl);
  assert.ok(finding);
  assert.equal(finding.fetched, false);
  assert.equal(finding.bytes, null);
  assert.ok(consumed < 25, `expected early cancel, consumed ${consumed}`);
  assert.equal(cancelled, true);
});

test("isPageUrlAllowedByAllowlist rejects evil-suffix hosts but keeps exact/prefix matches", () => {
  const allowlist = ["https://example.com"];
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com.evil.com/x", allowlist), false);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com", allowlist), true);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com/page", allowlist), true);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com?x=1", allowlist), true);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com#frag", allowlist), true);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com/page", ["https://example.com/"]), true);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com.evil.com/x", ["https://example.com/"]), false);
});

test("assertPublicUrl fails closed on empty DNS resolution without fetching", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    throw new Error(`unexpected remote fetch: ${String(url)}`);
  };
  const emptyResolveHost = async () => [];
  await assert.rejects(
    assertPublicUrl("https://example.com/page", emptyResolveHost),
    /cannot verify host is public/
  );
  await assert.rejects(
    guardedFetch("https://example.com/page", { resolveHost: emptyResolveHost, fetchImpl }),
    /cannot verify host is public/
  );
  assert.equal(calls.length, 0);
});

test("allowed page prefixes also bind the normalized path and reject credentials", () => {
  const sites = ["https://example.com/news/"];
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com/news/../sports/", sites), false);
  assert.equal(isPageUrlAllowedByAllowlist("https://example.com/news/local/../today", sites), true);
  assert.equal(isPageUrlAllowedByAllowlist("https://reader@example.com/news/", ["all"]), false);
});

test("public downloads require public IP answers, including normalized IPv6", async () => {
  for (const value of ["localhost.", "[::1]", "100.64.0.1", "192.0.2.5", "198.18.0.1", "2001:db8::1", "::ffff:7f00:1"]) {
    assert.equal(isPrivateLiteral(value), true, value);
  }
  assert.equal(isPrivateLiteral("2606:4700:4700::1111"), false);
  assert.equal(isPrivateLiteral("93.184.216.34"), false);
  await assert.rejects(assertPublicUrl("https://example.com", async () => ["invalid"]), /cannot verify/);
  await assert.rejects(assertPublicUrl("https://example.com", async () => ["93.184.216.34", "::1"]), /blocked/);
  await assert.rejects(assertPublicUrl("https://user@example.com", publicResolveHost), /credentials/);
});

test("guards bind the checked address to each hop, dispose redirects and reject before DNS", async () => {
  const hosts = [];
  const seen = [];
  let cancelled = false;
  const redirect = new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
    status: 302, headers: { location: "https://other.example/page" },
  });
  const opts = {
    resolveHost: async (host) => { hosts.push(host); return ["93.184.216.34"]; },
    allowUrl: (url) => url.startsWith("https://example.com/"),
    fetchImpl: async (url, options) => { seen.push([url, options.addresses]); return redirect; },
  };
  await assert.rejects(guardedFetch("https://example.com/page", opts), /PROPERTY_NOT_ALLOWED/);
  assert.deepEqual(hosts, ["example.com"]);
  assert.deepEqual(seen, [["https://example.com/page", ["93.184.216.34"]]]);
  assert.equal(cancelled, true);
});

test("the per-hop deadline covers DNS without starting a late fetch", { timeout: 1500 }, async () => {
  let calls = 0;
  const dns = Promise.withResolvers();
  const task = guardedFetch("https://example.com/page", {
    resolveHost: () => dns.promise, timeoutMs: 15,
    fetchImpl: async () => { calls++; return new Response(""); },
  });
  await assert.rejects(task, /UPSTREAM_TIMEOUT/);
  dns.resolve(["93.184.216.34"]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(calls, 0);
});

test("image counters exclude failed and SVG downloads and reject invalid bounds before fetching", async () => {
  const url = "https://example.com/news/";
  const calls = [];
  let discarded = 0;
  const options = {
    resolveHost: publicResolveHost,
    fetchImpl: async (src) => {
      calls.push(src);
      if (src === url) return new Response('<img src="hero.svg#one"><img src="cover.jpg"><img src="other.jpg">');
      if (src.endsWith("other.jpg")) return new Response("image");
      return new Response(new ReadableStream({ cancel() { discarded++; } }), { status: 404 });
    },
  };
  await assert.rejects(imagePageAudit([url], false, -1, 2, options), /INVALID_ARGUMENT/);
  await assert.rejects(imagePageAudit([url], false, 1, 1.1, options), /INVALID_ARGUMENT/);
  const out = await imagePageAudit([url], false, 2, 3, options);
  assert.deepEqual(calls, [url, url + "cover.jpg", url + "other.jpg"]);
  assert.equal(discarded, 1);
  assert.equal(out.audits[0].page_checks.images_fetched, 1);
});

test("an image audit reuses repeated sources and bounds downloads and output across a batch", async () => {
  const page = "https://example.com/news/";
  const images = Array.from({ length: 240 }, (_, i) => `<img src="picture-${i}.png" alt="caption">`).join("");
  const seen = [];
  const result = await imagePageAudit([page, page + "page2"], false, 400, 400, {
    allowlistOverride: [page], resolveHost: publicResolveHost,
    fetchImpl: async url => {
      if (url === page || url === page + "page2") return new Response(images);
      seen.push(url);
      return new Response("image");
    },
  });
  assert.equal(seen.length, 100);
  assert.equal(new Set(seen).size, seen.length);
  for (const audit of result.audits) {
    assert.equal(audit.images.length, 200);
    assert.equal(audit.images_not_reported, 40);
    assert.equal(audit.page_checks.images_fetched, 100);
  }
  assert.equal(result.overall.downloads_skipped_by_budget, 280);
});

test("small intrinsic dimensions are a local review signal, not an indexing verdict", async () => {
  const page = "https://example.com/news/";
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const result = await imagePageAudit([page], false, 1, 1, {
    allowlistOverride: [page], resolveHost: publicResolveHost,
    fetchImpl: async url => url === page ? new Response('<img src="cover.png">') : new Response(pixel),
  });
  assert.equal(result.audits[0].images[0].below_indexing_minimum, true);
  assert.doesNotMatch(JSON.stringify(result), /Google skips|Google's ~250/);
  assert.match(JSON.stringify(result), /heuristic/);
});

test("audit success excludes a failed download hidden by the presentation limit", async () => {
  const page = "https://example.com/news/";
  let completed = 0;
  const options = {
    allowlistOverride: [page], resolveHost: publicResolveHost,
    onComplete: () => { completed++; },
    fetchImpl: async url => url === page
      ? new Response('<img src="cover.png"><img src="missing.png">')
      : new Response("image", { status: url.endsWith("missing.png") ? 404 : 200 }),
  };
  const partial = await imagePageAudit([page], false, 2, 1, options);
  assert.equal(partial.audits[0].status, "ok");
  assert.equal(partial.audits[0].images.length, 1);
  assert.equal(completed, 0);
  await imagePageAudit([page], false, 1, 1, options);
  assert.equal(completed, 1);
});

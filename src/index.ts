/**
 * htmltomarkdown — Cloudflare Worker
 *
 * GET /html2markdown?target=<url>
 * Returns the fetched page as clean Markdown (Content-Type: text/markdown).
 */

// node-html-markdown references process.env.LOG_PERF in its utilities.
// Cloudflare Workers don't have the Node.js process global — polyfill it.
// @ts-ignore
globalThis.process = globalThis.process ?? { env: {} };

import { NodeHtmlMarkdown } from 'node-html-markdown';

// Shared instance for performance (reused across requests)
const nhm = new NodeHtmlMarkdown({
  codeFence: '```',
  bulletMarker: '-',
  codeBlockStyle: 'fenced',
});

interface Env {
  // No bindings needed for this worker
}

// ── Boilerplate removal ───────────────────────────────────────────────
// Selectors matched against the raw HTML before Markdown conversion.
const STRIP_SELECTORS = [
  // Structural boilerplate tags (also catches article headers/footers,
  // which is usually desirable when saving a page as a document)
  'header',
  'footer',
  'nav',
  'aside',
  // Non-content noise
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'svg',
  'form',
  'button',
  'select',
  'dialog',
  // ARIA landmark roles
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="complementary"]',
  '[role="search"]',
  '[role="menu"]',
  '[role="dialog"]',
  // Common class/id patterns for nav bars, ads, promos, overlays
  '[class*="advert"]',
  '[id*="advert"]',
  '[class*="sponsor"]',
  '[id*="sponsor"]',
  '[class*="promo"]',
  '[id*="promo"]',
  '[class*="breadcrumb"]',
  '[id*="breadcrumb"]',
  '[class*="sidebar"]',
  '[id*="sidebar"]',
  '[class*="newsletter"]',
  '[id*="newsletter"]',
  '[class*="cookie"]',
  '[id*="cookie"]',
  '[class*="paywall"]',
  '[id*="paywall"]',
  '[class*="social-share"]',
  '[class*="share-buttons"]',
  '[aria-hidden="true"]',
  // Accessibility "skip to content" links
  '[class*="skip-link"]',
  '[class*="skip-to"]',
];

function stripBoilerplate(resp: Response): Response {
  let rewriter = new HTMLRewriter();
  for (const selector of STRIP_SELECTORS) {
    rewriter = rewriter.on(selector, {
      element(el) {
        el.remove();
      },
    });
  }
  return rewriter.transform(resp);
}

export default {
  async fetch(request: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // ── Only accept GET ──────────────────────────────────────────────
    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    // ── Parse target URL from query ──────────────────────────────────
    const target = url.searchParams.get('target');
    if (!target) {
      return new Response(
        'Missing query parameter: target\n\nUsage: GET /html2markdown?target=https://example.com/page',
        { status: 400, headers: { 'content-type': 'text/plain' } },
      );
    }

    // Basic guard: reject non-HTTP(S) targets
    let targetUrl: URL;
    try {
      targetUrl = new URL(target);
      if (!['http:', 'https:'].includes(targetUrl.protocol)) {
        throw new Error('Invalid protocol');
      }
    } catch {
      return new Response('Invalid target URL — only http/https URLs are supported', {
        status: 400,
        headers: { 'content-type': 'text/plain' },
      });
    }

    // ── Fetch the target page ────────────────────────────────────────
    const strip = url.searchParams.get('strip') !== '0'; // on by default
    let html: string;
    let finalUrl: string;
    try {
      let resp = await fetch(targetUrl.toString(), {
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; HtmlToMarkdown/1.0; +https://github.com/your-org/htmltomarkdown)',
          accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'follow',
      });

      if (!resp.ok) {
        return new Response(
          `Upstream fetch failed: ${resp.status} ${resp.statusText}`,
          { status: 502, headers: { 'content-type': 'text/plain' } },
        );
      }

      if (strip) {
        resp = stripBoilerplate(resp);
      }

      html = await resp.text();
      finalUrl = resp.url; // follow redirects
    } catch (err) {
      return new Response(
        `Error fetching target URL: ${err instanceof Error ? err.message : String(err)}`,
        { status: 502, headers: { 'content-type': 'text/plain' } },
      );
    }

    // ── Convert HTML → Markdown ──────────────────────────────────────
    let markdown: string;
    try {
      markdown = nhm.translate(html);
    } catch (err) {
      return new Response(
        `Conversion error: ${err instanceof Error ? err.message : String(err)}`,
        { status: 500, headers: { 'content-type': 'text/plain' } },
      );
    }

    // ── Build a nice filename hint from the source URL ───────────────
    const hostname = targetUrl.hostname.replace(/^www\./, '');
    const filename = `${hostname}-${Date.now()}.md`;

    // ── Return markdown ──────────────────────────────────────────────
    return new Response(markdown, {
      status: 200,
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
        'x-source-url': finalUrl,
      },
    });
  },
};
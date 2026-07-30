# htmltomarkdown

A Cloudflare Worker that converts any HTML page to clean Markdown.

**Endpoint:** `GET /html2markdown?target=<url>` → `Content-Type: text/markdown`

## Quick start

```bash
npm install
npx wrangler deploy
```

## Usage

```bash
curl -s https://your-worker.workers.dev/html2markdown?target=https://example.com
```

### Bookmarklet

Open `bookmarklet.html` in a browser, replace `YOUR-WORKER.workers.dev` with your
deployed worker URL, then drag the bookmarklet to your bookmarks bar. Click it
on any page to download a `.md` version.

## Development

```bash
npm install
npx wrangler dev
```

## How it works

1. Worker receives `GET /html2markdown?target=<url>`
2. Fetches the target page, follows redirects
3. Parses HTML with `node-html-parser` and converts it via `node-html-markdown`
4. Returns the result as `text/markdown`
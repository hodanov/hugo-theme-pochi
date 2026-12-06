# Pochi — Hugo Theme

## Local Development

- Install pinned Hugo/Node (see `mise.toml`): `mise install`
- Install deps and sync vendor libraries:
  - `npm ci`
  - `npm run vendor:sync` (copies Fuse/Mark into `assets/js/vendor/`)
- Start preview: `npm run serve`

## Search Vendors (CSP/Offline)

- Fuse.js and Mark.js are vendored via Hugo Pipes.
- Files live under `assets/js/vendor/` with stable names: `fuse.js`, `mark.js`.
- To update:
  - Bump versions in `package.json` devDependencies.
  - Run `npm i` then `npm run vendor:sync`.
  - Verify with `npm run vendor:verify`.

## Like Button

The left sidebar on single post pages includes a like button (`#icon-heart`). It works with an external counter API, independent of giscus comments.

### How it works

- On page load, the button fetches the current count via `GET <apiBase>/like?slug=<slug>`.
- On click, it sends `POST <apiBase>/like?slug=<slug>` and increments the count.
- Duplicate likes are prevented client-side with `localStorage` (`liked:<slug>`).
- The button reads `data-like-api` and `data-like-slug` attributes from the template.

### Site configuration

Add the API base URL to your Hugo `params`:

```yaml
# params.yaml
likeApi:
  baseUrl: "https://like.example.com"
```

### Counter API (Cloudflare Worker)

A reference implementation lives in `workers/like-counter/` at the site repository level (not inside the theme).

Setup:

```bash
cd workers/like-counter
npm install
npx wrangler login
npx wrangler kv namespace create LIKES            # production
npx wrangler kv namespace create LIKES --preview   # local dev
```

Paste the returned IDs into `wrangler.toml`, then:

```bash
npx wrangler dev --env preview   # local dev at localhost:8787
npx wrangler deploy              # deploy to Cloudflare
```

Set `ALLOWED_ORIGIN` in `wrangler.toml` to match your blog domain for CORS protection.

## Template Contract

- Each page template renders exactly one `.main-content` wrapper (`<main>`), the target of the skip link.

## Navigation

Pages are plain documents and the browser navigates between them. Speculation rules (`layouts/partials/head/speculation_rules.html`) let Chromium browsers prerender a same-site page when the reader is about to open it (hover on desktop, the links in view on mobile), so the click shows it at once; other browsers ignore the rules. The back button restores the page where it was left (back/forward cache). Search results, links with a query and nofollow links are not prerendered.

```yaml
navigation:
  speculation: prerender # or "prefetch" (the HTML only), or "none"
```

Why there is no PJAX, with measurements: `docs/plan/2026-12-06_p8-pjax-decision.md`.

## Site Configuration

### Related posts

The related posts under each post come from Hugo's `.Related`, ranked by the site's `related` config. Hugo's default leaves out posts newer than the one being read, so the newest posts never appear. Recommended:

```yaml
related:
  includeNewer: true # newer posts count too
  threshold: 80 # a shared tag is needed; the category and the date only order them
  toLower: true
  indices:
    - name: tags
      weight: 100
    - name: categories
      weight: 50
    - name: date
      weight: 10
```

Lower `threshold` (for example to 40) to fill in posts that share only a category.

### Comments (Giscus)

The Giscus iframe loads lazily (`data-loading="lazy"`), when the comments come near the screen, and the theme keeps the height of an empty comment form before it arrives. To load it with the page instead, set:

```yaml
comment:
  provider: giscus
  giscus:
    loading: eager
```

### Code highlighting

The theme colors code blocks itself (`assets/css/components/syntax.css`, with the `--pochi-syntax-*` tokens): a dark block in both themes, close to Chroma's `native` style, with every color at 4.5:1 or more. It needs Chroma to write classes instead of inline styles:

```yaml
markup:
  highlight:
    noClasses: false
```

With classes, `markup.highlight.style` is not used. Without this setting, Chroma's inline styles (the `style` you set) still apply.

### SNS cards and structured data

The theme writes Open Graph, the Twitter card and JSON-LD itself (`partials/head/social.html` and `schema.html`), instead of Hugo's `_internal/opengraph.html` and `_internal/twitter_cards.html`. Those read `params.images` as a list of images, while this theme uses `params.images` for image settings.

`og:image` comes from the first of these that exists. With an image the card is `summary_large_image`, without one it is `summary`.

1. `featuredImage` as a page resource. AVIF and WebP fall back to the JPG / PNG of the same name, since not every SNS crawler reads them. Images wider than 1200px are scaled down to 1200px, keeping the aspect ratio.
2. `featuredImage` as a path under `static/`, with the same fallback.
3. `params.logo` (JPG or PNG).

SVG is never used. JSON-LD marks posts in `mainSections` as `BlogPosting` and other pages as `WebPage`, and adds a `BreadcrumbList` to every page but the home page.

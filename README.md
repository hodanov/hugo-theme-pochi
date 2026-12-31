# Pochi — Hugo Theme

## Local Development

- Install pinned Hugo/Node/pnpm (see `mise.toml`): `mise install`
- Install deps and sync vendor libraries:
  - `pnpm install --frozen-lockfile`
  - `pnpm run vendor:sync` (copies Fuse/Mark into `assets/js/vendor/`)
- Start preview: `pnpm run serve`

## Search Vendors (CSP/Offline)

- Fuse.js and Mark.js are vendored via Hugo Pipes.
- Files live under `assets/js/vendor/` with stable names: `fuse.js`, `mark.js`.
- To update:
  - Bump versions in `package.json` devDependencies.
  - Run `pnpm install` then `pnpm run vendor:sync`.
  - Verify with `pnpm run vendor:verify`.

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
pnpm install
pnpm exec wrangler login
pnpm exec wrangler kv namespace create LIKES            # production
pnpm exec wrangler kv namespace create LIKES --preview   # local dev
```

Paste the returned IDs into `wrangler.toml`, then:

```bash
pnpm exec wrangler dev --env preview   # local dev at localhost:8787
pnpm exec wrangler deploy              # deploy to Cloudflare
```

Set `ALLOWED_ORIGIN` in `wrangler.toml` to match your blog domain for CORS protection.

## Ask

A page where readers ask a question and get an answer from the posts, with links to the posts it rests on. The theme draws the page; answering is an API of the site's own (an LLM over a search index of the posts, say).

### Site configuration

Make a page with `layout: ask`. Its text is the lead above the question. The page is not an article: it fills the window under the nav bar, without the card, the breadcrumbs or a featured image:

```markdown
---
title: "Ask"
layout: "ask"
---

Ask a question and it is answered from the posts.
```

Then give the endpoint in `params`:

```yaml
# params.yaml
ask:
  endpoint: "/api/ask"
  turnstileSiteKey: "" # optional: a Cloudflare Turnstile site key
  maxChars: 200 # optional: the longest question, in characters (default 200)
  examples: # optional: questions to ask in one click
    - "How is the site built?"
```

- Without `endpoint` the page says that asking is not available yet (`ask_unavailable`).
- The question is the page's largest text. Once sent, the part around it shrinks and the question, still in its field, heads the answer below, with the posts it rests on beside it (below it on a narrow screen). Edit it to ask again, or start over with "Ask another question". Pointing at an `[n]` in the answer marks its post. Ctrl+Enter (Cmd+Enter) sends.
- `examples` are per language: give them in `languages.<lang>.params.ask.examples` on a multilingual site.
- With `turnstileSiteKey`, the page loads Cloudflare Turnstile (`https://challenges.cloudflare.com`; allow it in a Content Security Policy) and sends its token with each question. The widget shows only when the reader must be asked something (`appearance: interaction-only`); a question sent before the check is done goes when it is. Each question needs a check of its own; after an answer, the next one starts when the reader turns to the question again, so its box does not show over the answer. Without it, no third-party script loads and no token is sent.
- The strings are `ask_*` in `i18n/`, and a site can override any of them in its own `i18n/`. `ask_caution` (the answer can be wrong) is shown with every answer. `ask_note` is the site's to add, below the examples, such as what it keeps of a question; the theme has none.

### API

`POST <endpoint>` with `Content-Type: application/json`:

```json
{
  "question": "How is the site built?",
  "lang": "en",
  "token": "<Turnstile token, only with a site key>"
}
```

`question` is trimmed and at most `maxChars` characters; `lang` is the page's language. A `200` response is one of:

```json
{
  "status": "answered",
  "answer": "Hugo builds it [1].",
  "sources": [
    {
      "n": 1,
      "title": "…",
      "url": "https://…/post/",
      "section": "Setup",
      "publishDate": "2024-05-03T09:00:00+09:00",
      "kind": "post"
    }
  ]
}
```

```json
{
  "status": "not_found",
  "related": [{ "title": "…", "url": "https://…/post/", "publishDate": "…" }]
}
```

`status` may also be `"busy"` (no more answers for now), with `related` as for `not_found`.

- `answer` is plain text: paragraphs are split on blank lines, and each `[n]` that names a source becomes a link to it. It is never read as HTML, and links come only from `sources` and `related`, never from the answer.
- `section` (the heading the source was found under) may be empty. `kind`, `"post"`, `"short"` or `"page"`, is optional, in `sources` and `related`: it is shown before the date. `publishDate` may be empty, and no date is shown.
- `429` says the reader asked too often, `403` that the Turnstile check failed; any other error says the question could not be answered just now.

`workers/ask-hodalog/` in the hodalog.com repository is an implementation on Cloudflare Workers AI.

## Graph

A page showing how the posts connect, as a map to move around in and as a list. The theme draws a graph the site has made; it computes nothing itself.

### Adding the page

Put the graph in `data/graph/computed.json` and make a page with `layout: graph`. The map fills the window under the nav bar, with the title, the page's text (keep it to a sentence or two) and the controls over it; a `featuredImage` is not shown:

```markdown
---
title: "Graph"
layout: "graph"
---

How the posts connect.
```

Without the data the page says that the graph is not available yet (`graph_unavailable`).

### The look of the map

```yaml
# params.yaml
graph:
  look: cosmos # or cyber
```

- `cosmos` (the default): a night sky whose stars twinkle and join into constellations in dark, cut gems on a crystal lattice in light. The pointer or a finger is a light: stars near it brighten, stones catch it and the lattice splits it into colors.
- `cyber`: a HUD in dark, a blueprint in light. Nothing in it moves by itself.

Only the look changes, not what readers can do. A page may choose its own with `graph.look` in its front matter. An unknown name warns at build time and gives `cosmos`.

In `cosmos` a point sparkles as much as it is recent (`freshness`). The sparkle stops by a button under the zoom buttons, by itself after 30 seconds without any use of the page, while the map is off the screen, and altogether with reduced motion. With forced colors the map is drawn as in `cyber`.

### Data

```json
{
  "communities": [
    {
      "id": 0,
      "label": "目次と見出し",
      "en": "Headings and contents",
      "summary": "…",
      "summaryEn": "…",
      "size": 8,
      "freshness": 2.6
    }
  ],
  "nodes": [
    {
      "id": "d:p-03-with-toc",
      "kind": "post",
      "label": "Post With TOC",
      "url": "/posts/p-03-with-toc/",
      "date": "2024-03-10",
      "x": -120,
      "y": 20,
      "rank": 1.4,
      "community": 0,
      "betweenness": 0.42,
      "freshness": 0.53
    },
    {
      "id": "e:toc",
      "kind": "entity",
      "type": "concept",
      "label": "目次",
      "en": "Table of contents",
      "x": -230,
      "y": 40,
      "rank": 1.6,
      "community": 0,
      "freshness": 0.53
    }
  ],
  "edges": [{ "source": "d:p-03-with-toc", "target": "e:toc", "type": "about" }]
}
```

- `kind` is `post`, `short` or `entity` (what posts are about); an entity's `type` is `tech`, `concept`, `project`, `place` or `thing`. `en` and `summaryEn` are optional: English pages use them where they are given.
- The posts are the default language's. On another language's page (a translation of the page, `index.<lang>.md`) a post that is translated has its translation's title and link; one that is not keeps its own, marked with its language (`lang`, and "Read it (日本語)" on the link).
- `x` and `y` are the places on the map, in any unit; `rank` (about 1 on average) sets a point's size and which names show first. The key and the help tell readers that a bigger point connects more posts and subjects, so give it a measure of that (hodalog.com uses PageRank over the `about` and `mentions` lines); shorts are all drawn in one size. Posts and shorts have the color of their community, which goes by its `id` through six colors (`--pochi-graph-post-1` … `-6`). The 8 posts with the highest `betweenness` are marked as bridges between topics. Communities under 3 points get no name on the map.
- `freshness` is optional and says how recent things are, apart from how big they are. A node's is from 1 (current) to 0 (long ago): its color fades toward `--pochi-graph-old`. A community's is any number: the list shows the highest first (without it, the order given). How to count it is the site's choice. The years beside a topic and a subject come from the posts' `date`.
- An edge's `type` is `about`, `mentions`, `continues`, `revisits`, `links`, `broader` or `similar`; another one is shown as "Connected". It points from the newer post to the older one, from a post to an entity, and from an entity to a broader one. `similar` is drawn dotted, and those lines can be turned off; below 768px they start off, as they are many on a small map. That is only about the map's web of lines: a selected point keeps its own, and the panel, the ways and the constellations of `cosmos` have them either way.
- An edge to a node that is not in `nodes` is left out, with a warning at build time.

### What readers can do

- Press "Surprise me" for a post by chance, from any year.
- Go back through the years with a slider: the map shows only what had been written by that month (a subject appears with the first post connected to it). A button plays the years, and they go by once when the page opens; a touch of the map skips that, and reduced motion leaves both out. Without dates in the data there is no slider.
- Click a point, or a topic's name, to see what it connects to in a panel that is there only while something is selected; open the post, from a topic's panel too (it lists the topic's posts, newest first, each with a link and a button that goes to its point, apart from its subjects, which are folded on a phone); look for the shortest way between two points. Ctrl (⌘) + scroll or a pinch zooms, and a plain scroll scrolls the page.
- The canvas is hidden from assistive technology. The buttons, the slider and the panel do all it does: every point can be reached from the list of topics ("Show on the map", then the point in the panel). The list is there without JavaScript too.
- The script (`js/graph.js`), the styles (`css/components/graph.css`), those of the look (`graph-cosmos.js` and `graph-cosmos.css`, for `cosmos` only) and the map's data load on this page only. The strings are `graph_*` in `i18n/`, the colors `--pochi-graph-*` in `tokens.css`.

## Year

A look back at a year, on the graph: the year's posts and shorts light up one by one in the order they were written, light runs from each to its subjects, and at the end they join into a constellation of the year's own. Under the map come the page's text (what kind of year it was), the topics that grew and everything written that year.

### Adding the page

```markdown
---
title: "2026 in Review"
layout: "year"
year: 2026
headline: "The year in one line"
---

### A thing that was done

What was done and what came of it, with [links to the posts](/posts/a-post/).
```

- `year` is required: a build without it fails. `headline` is optional; the replay ends with it, and it is the heading (h2) of the page's text, so start the text's own headings at h3.
- Each part of the text (a heading and what follows it) that links to posts of the year gets a button that leaves only their stars on the map. The links are all it needs.
- The page tells only what was written. A month or a topic without posts is left out, not shown as empty: a blog does not know what its writer did besides.

### Data

The graph is `data/years/<year>/map.json`, in the shape of `data/graph/computed.json` ([Graph](#graph)); without it the page uses `data/graph/computed.json` itself. Copy the graph there once the year is over. The places of the points change whenever the graph is worked out anew, so without the copy the year's constellation would change its shape with every new post. Posts later than the year are left out.

A node of a thread of shorts may have the others' ids in `members`: they count as shorts, and are one star.

### What readers can do

- Play the year, about 25 seconds for 50 posts and shorts. It never starts by itself, and it can be paused. A post takes longer than a short, so that its title can be read.
- Go through the year with the slider, a post a step.
- Click a star to open its post, or show a part of the text or a topic on the map.
- With reduced motion the finished constellation is there from the start and nothing plays; the slider still works. The sparkle has the graph page's stop button and stops by itself as there.
- The canvas is hidden from assistive technology: all that is on it is in the page's text and lists, without JavaScript too.

The map is drawn as the graph page's `cosmos` (stars in dark, gems in light), whatever `params.graph.look` is, and plainly with forced colors. The script (`js/graph-year.js`, with `graph-cosmos.js`) and the styles (`css/components/graph-year.css`, after the graph's) load on this page only. The strings are `year_*` in `i18n/`, some `graph_*` too.

## Template Contract

- Each page template must render exactly one `.main-content` wrapper. PJAX navigation relies on swapping this node.
- Put everything that changes per page inside `.main-content`, including the hero of a fixed page (`molecules/hero.html`, rendered as the first child of `<main>`), so one swap replaces it.
- A `<script>` inside `.main-content` does not run when PJAX swaps the page in, unless it has a `src` and is marked `data-pochi-page-script` (as the graph page's): then it runs again on each visit, so it must set up its page-wide listeners once only, and clean up on `pochi:afterSwap`. A site's own scripts go in its `layouts/partials/hooks/body-end.html`, which the theme renders at the end of `<body>` on every page when it exists. Such a script runs once per full load: it finds its elements again on `pochi:afterSwap` (a `CustomEvent` on `document` after each swap), as `like-button.js` does.

## Site Configuration

Set `params.mainSections` (for example `[posts]`). It picks what the home page, the archives, the related posts and the home feed list; when it is unset, Hugo picks the section with the most pages, which changes as sections grow.

### Home page

The home page is a hub in one column, without sidebars or pagination. From the top:

1. The site's title (the page's h1), its `params.description` and the links of the `home` menu. The first link is the main action and is filled with the accent color.
2. The latest posts from `mainSections`, then a link to the first section's list (for example `/posts/`), which has every post, paged, with the sidebars.
3. The latest shorts, when there are any, then a link to `/shorts/`.
4. The search form and the categories, most posts first, with their counts.
5. `params.profile`, when set.

```yaml
menus:
  home:
    - name: Read the blog
      url: /posts/
      weight: 1
    - name: About this website
      url: /about-this-website/
      weight: 2
params:
  home:
    posts: 5 # latest posts (default 5)
    shorts: 3 # latest shorts; a thread counts once (default 3)
```

Menus set under a language replace the site's menus for that language, `main` included, so a language with menus of its own lists `home` there too. Give the posts section a `content/posts/_index.md` with a `title`, as the list's heading. The categories are named by their title too (`content/categories/<name>/_index.md`).

### Footer menu

The `footer` menu puts links in the footer, for the pages that need not take up room in the nav bar:

```yaml
menus:
  footer:
    - name: About this website
      url: /about-this-website/
      weight: 1
    - name: Contact
      url: /contact/
      weight: 2
```

The links come before the copyright: on the same line where both fit, above it on a phone. The menu that opens from the side below 960px lists them too, under the `main` menu. Entries are one level deep. As with `home`, a language with menus of its own lists `footer` there too. Without the menu, the footer is the copyright line alone.

### Shorts

Notes too small for a post go in `content/shorts/`, one bundle each, named by the time they were written. Only `publishDate` is needed; a title is optional. They get a list at `/shorts/` with each short in full, a page each, and a feed of their own (`/shorts/index.xml`), and stay out of the post lists, archives, related posts and the home feed. The home page shows the latest few in a section of their own.

```yaml
permalinks:
  shorts: /shorts/:contentbasename/
```

```markdown
---
publishDate: 2026-12-12T15:30:00+09:00
draft: false
---

The text of the short.
```

Give `content/shorts/_index.md` a `title` (the list's heading) and a `description` (shown under it).

A short can follow another one: give it `thread` with the id (bundle name) of the short that starts the thread. Threads are one level deep, so name the first short, not a follow-up. The list shows the first short with its follow-ups folded under it (a `<details>` that opens and closes at once); each short's page shows the whole thread. A short whose `thread` names no such short is shown on its own, with a build warning.

```markdown
---
publishDate: 2026-12-12T18:00:00+09:00
draft: false
thread: "2026-12-12-1530"
---
```

Optional settings:

```yaml
params:
  shorts:
    pagerSize: 20 # shorts per list page (threads count once); default: the site's pagerSize
    avatar: /image/me.avif # beside the list heading; default: params.profile.profileImage
```

The list heading shows the avatar and `params.profile.name`, when set.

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

To rank them yourself (by meaning, with embeddings, say), put the ranking in `data/related.json` and set:

```yaml
params:
  related:
    provider: data # hugo (the default) | data
    data: related # data/<data>.json
```

The file lists each post's related posts by language and slug, best first:

```json
{
  "ja": { "my-post": ["near-post", "next-post"] },
  "en": { "my-post": ["near-post"] }
}
```

A slug that names no post in `mainSections` is skipped, and Hugo's `.Related` fills in what is left, so a post the file does not list yet (a new one) still gets related posts. Remove `provider` to go back to Hugo's ranking.

### Search

The search page looks in `index.json` with Fuse (every word must appear). To put a search by meaning of your own in front of it, set:

```yaml
params:
  search:
    provider: hybrid # fuse (the default) | hybrid | api
    endpoint: /api/search
```

- `hybrid`: the endpoint's results first, then the keyword results it did not find (shorts, say, or a word it missed).
- `api`: the endpoint's results only.

Either falls back to the keyword search when the endpoint fails, answers with something else, or takes more than 2 seconds. Without `endpoint`, `provider` is ignored.

The page asks `GET <endpoint>?q=<question>&lang=<language>&limit=10` and expects the posts worth showing, best first (the endpoint decides what is close enough):

```json
{
  "results": [
    {
      "title": "…",
      "url": "https://…/post/",
      "publishDate": "…",
      "summary": "…"
    }
  ]
}
```

A result is shown as the card of the page in `index.json` with the same path; one that `index.json` does not hold (a post newer than the page) is shown from `title`, `summary` and `publishDate`.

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

SVG is never used. JSON-LD marks posts in `mainSections` as `BlogPosting`, shorts as `SocialMediaPosting` and other pages as `WebPage`, and adds a `BreadcrumbList` to every page but the home page.

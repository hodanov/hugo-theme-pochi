# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Pochi is a Hugo theme for the hodalog.com blog. It supports light/dark mode, client-side search (Fuse.js + Mark.js), PJAX navigation, i18n (ja/en), like button (external API), and Giscus comments. Hugo minimum version: 0.158.0 (`theme.toml`).

## Build & Development Commands

Hugo, Node and pnpm versions are pinned in `mise.toml` (single source of truth for local dev and CI; keep Hugo in sync with the site repo). Run `mise install` before the commands below. JS dependencies are managed with pnpm (`pnpm-lock.yaml`); never use npm or npx. Its supply-chain settings live in `pnpm-workspace.yaml`: `minimumReleaseAge` (14 days, so a version range must allow a release at least that old), `trustPolicy: no-downgrade`, and `allowBuilds` (dependencies' install scripts stay off unless listed as true; a new dependency with one stops the install until it is listed).

```bash
pnpm install --frozen-lockfile # Install dependencies
pnpm run vendor:sync         # Copy Fuse/Mark/normalize into assets/js/vendor/ (required after install)
pnpm run serve               # Dev server with live reload via example_site
pnpm run build               # Production-like build of example_site
pnpm run lint                # Prettier check + stylelint and contrast ratchets
pnpm run lint:css            # stylelint ratchet (lint:css:update rewrites the baseline)
pnpm run lint:contrast       # WCAG contrast of token pairs (scripts/contrast-pairs.json)
pnpm run lint:html           # Build unminified site + html-validate ratchet (lint:html:update)
pnpm run format              # Auto-format all files with Prettier
pnpm run e2e                 # Playwright E2E tests (auto-starts Hugo server)
pnpm run vrt                 # Visual regression tests in Docker (see below)
pnpm run vrt:update          # Re-generate changed VRT baselines in Docker
pnpm run a11y                # axe + landmark/heading outline in Docker (see below)
pnpm run a11y:update         # Rewrite the axe baseline and changed outline snapshots
pnpm run lighthouse          # Lighthouse on the static build (report only, see below)
pnpm run style:diff          # Computed-style diff of the CSS against origin/main (see below)
pnpm run build:snapshot      # Deterministic static build used by VRT (.snapshot/site)
pnpm run vendor:verify       # Verify vendored files match node_modules
pnpm run vendor:update       # Bump patch versions & re-vendor
pre-commit run --all-files   # gitleaks + actionlint, zizmor, shellcheck (.pre-commit-config.yaml)
```

### Running a single E2E test

```bash
pnpm exec playwright test tests/e2e/f-03-theme-toggle.spec.js
```

### Playwright setup (first time)

```bash
pnpm exec playwright install --with-deps chromium
```

### CI pipeline

CI runs three independent jobs: `lint` (Prettier, stylelint and contrast ratchets), `build` (Hugo build + html-validate ratchet), `vendor` (integrity check). E2E runs in a separate workflow, VRT and a11y run in `snapshot.yml` (jobs `vrt` and `a11y`), Lighthouse runs in `lighthouse.yml` (report only, not required), and `lint-gha.yml` (job `pre-commit`) runs the hooks in `.pre-commit-config.yaml`: actionlint, zizmor (security audit of the workflows), shellcheck and gitleaks. Workflows grant write scopes per job, never at the top, and check out with `persist-credentials: false`; a zizmor finding is fixed, not suppressed, unless a `# zizmor: ignore[...]` comment gives the reason. All workflows install Hugo and Node from `mise.toml` via `jdx/mise-action`. `main` is protected: `lint`, `build`, `vendor`, `e2e`, `vrt` and `a11y` are required status checks.

### Visual regression tests (VRT)

- Baselines live in `tests/vrt/__snapshots__/` and are committed to git. They are only ever produced inside the official Playwright Docker image (`linux/amd64`), so `pnpm run vrt` / `vrt:update` need Docker. On Apple silicon, enable "Use Rosetta for x86_64/amd64 emulation" in Docker Desktop.
- `scripts/pw-docker.sh` builds `example_site` with `scripts/build-site.sh` (likeApi removed, footer year fixed, `TZ=UTC`) and runs `playwright.snapshot.config.js` against a static server. That config refuses to run outside the container.
- The styleguide page (`example_site/content/page/styleguide/`) is excluded from lists, search, related posts and the sitemap; VRT shoots it section by section.
- Two shots run with forced colors (Windows high contrast), where backgrounds and shadows are replaced by system colors.
- When a UI change is intended, run `pnpm run vrt:update`, review the PNG diff, and commit the updated baselines with the change. Delete baselines that a renamed test no longer produces.
- Dependabot PRs for `@playwright/test` are excluded from auto-merge (the browser and Docker image change with it). Check out the PR branch, run `pnpm run vrt:update`, review, and push the baselines before merging.
- Vendor auto-update PRs are created with `GITHUB_TOKEN`, so CI does not run on them and required checks stay pending; merge them manually as an admin after checking the diff.

### Ratchets (stylelint, html-validate, contrast, axe)

Existing findings are recorded as counts, and every check must match its baseline exactly (`scripts/lib/ratchet.cjs`): a new or increased finding fails, and so does a decrease, which is fixed by re-running the matching `*:update` script and committing the tighter baseline. Fix new findings instead of updating the baseline to hide them.

- stylelint (`.stylelintrc.json`): rules at `error` severity are not ratcheted and must have no violations. They allow no raw colors outside `tokens.css` (hex, named colors, color functions, `light-dark()`), only `var(--pochi-z-*)` in `z-index` and `var(--pochi-radius-*)` in `border-*radius` (or `0`), no raw times, easing keywords, `all`, `cubic-bezier()` or `steps()` in `transition*` / `animation*` (use the motion tokens; hover feedback comes from `base.css`), and no `!important` (the two that stay carry a `stylelint-disable-next-line` comment with the reason). The warnings are counted per `rule[property]` in `tests/baselines/stylelint.json`; custom properties share the key `--*`. They ask for a token in `font-size` and a unitless `line-height`; both are at 0, so any new warning fails.
- html-validate (`.htmlvalidate.json`): counts per rule in `tests/baselines/html-validate.json`, over an unminified build in `.snapshot/html`. Hugo's alias redirect pages are skipped. The same run counts `ZgotmplZ` (what Go's html/template prints where it refused a value) as `template-zgotmplz`; it has no baseline entry, so one fails.
- Contrast (`scripts/check-contrast.mjs`): resolves the tokens in `tokens.css` for light and dark (`var()`, `light-dark()`, `color-mix()`, alpha compositing) and checks each pair in `scripts/contrast-pairs.json` with WCAG 2.1 contrast, and with APCA where the pair sets `apcaMin` (body text: Lc 75; elsewhere APCA is printed for reference). A failing pair must carry the roadmap audit ID in `known`, and a known failure that starts passing fails until the ID is removed. It also checks the theme wiring: `color-scheme` on `:root` / `:root.light` / `:root.dark` (which set nothing else), the `@supports not (color: light-dark(...))` fallback redeclaring every `light-dark()` token with its light value, and the `theme-color` meta tags in `head/meta.html` matching `--pochi-card`. When adding a color token, add the pairs it is used in.
- a11y (`tests/a11y/`, Docker like VRT, pages in `pages.js` at 1280px, a few also at 375px): axe (WCAG 2.0–2.2 A/AA + best-practice, including the 24px `target-size`) per page and theme, counted per rule in `tests/a11y/known-violations.json`; the landmark/heading outline from the accessibility tree is a text snapshot per page in `tests/a11y/__snapshots__/`. `pnpm run a11y:update` (`A11Y_UPDATE=1`) rewrites both. `target-size.spec.js` (not a ratchet) checks that the main controls are at least 44px. `measure.spec.js` (not a ratchet) checks the line length of Japanese body text (20+ full-width characters at 375px, 36–42 at 1280px) and that no page scrolls sideways at 320–1280px.

### Lighthouse

`pnpm run lighthouse` builds `.snapshot/site`, serves it with gzip and runs Lighthouse 3 times per page (mobile defaults) through its Node API (`scripts/lighthouse.mjs`), keeping the median run. Pages and assertions live in `scripts/lighthouse-targets.json` (Lighthouse CI's assertion shape): `warn` is only reported, `error` exits 1. Reports and `summary.md` go to `.lighthouse/`; on CI the table is written to the job summary and the reports are uploaded as the `lighthouse-reports` artifact. Chrome is Playwright's Chromium unless `CHROME_PATH` is set. Lighthouse CI itself is not used because its pinned dependencies carry known vulnerabilities.

### Computed-style diff

`pnpm run style:diff` (`scripts/style-diff.mjs`, host Chromium) is for CSS refactors that must not change the look. It builds example_site from the working tree and from a base ref (`--base`, default `origin/main`, via `git archive`), then renders the working-tree HTML twice per page, once with each CSS bundle, and compares every computed property of every element and its `::before` / `::after` (colors normalized to 8-bit sRGB). It covers the a11y pages × light / dark × 375 / 768 / 1280px × four states: `default`, `hover` and `focus` (the CSS's `:hover` / `:focus*` are rewritten to always match, with the same specificity) and `active` (every `aria-pressed` / `aria-expanded` set to `true`, share buttons marked `data-copied`, side nav opened with `showModal()`, scroll-to-top shown). Changes inherited from the parent are folded into the parent, and a difference must show up on a second read to count. The report goes to `.snapshot/style-diff/report.md`; exit 1 means something differs. Narrow a run with `--pages`, `--themes`, `--widths`, `--states`. It is not in CI: put the expected differences in the PR instead.

## Architecture

### Template layer (`layouts/`)

- `_default/baseof.html` — base skeleton; blocks: `header`, `main`, `footer`
- Page types: `home.html`, `_default/single.html`, `_default/list.html`, `_default/terms.html`, `_default/search.html`, `_default/ask.html` (`layout: ask`; README "Ask"), `_default/graph.html` (`layout: graph`; README "Graph"), `_default/year.html` (`layout: year`; README "Year"), `posts/single.html`, `shorts/list.html`, `shorts/single.html`, `archives/list.html`, `404.html`
- Feeds: `_default/rss.xml` (Hugo's built-in one with the changes listed at its top; the home feed holds mainSections only)
- Partials follow atomic design: `atoms/`, `molecules/`, `organisms/`, `core/`, `head/`
- **PJAX contract**: every page must render exactly one `.main-content` wrapper. PJAX swaps this node during navigation.

### Asset pipeline (`assets/`)

- **CSS**: Hugo Pipes bundles all CSS in `core/resources_css.html` into cascade layers `reset, tokens, base, layout, components, utilities`: a later layer beats an earlier one whatever the specificity, so specificity and file order only matter inside a layer. A new CSS file must be added to its layer's list there; a listed file that does not exist fails the build. The one exception is `css/components/graph.css` (and `graph-cosmos.css`, `graph-year.css`), which `_default/graph.html` and `_default/year.html` load by themselves (into the same `components` layer), so other pages do not carry it; `navigation.js` loads a stylesheet inside `.main-content` before it swaps the page in. Design tokens live in `css/tokens.css` in two tiers: primitive colors (OKLCH, named by lightness, e.g. `--pochi-gray-97`) and semantic tokens (`--pochi-text`, `--pochi-z-*`, `--pochi-radius-*`, `--pochi-duration-*`, `--pochi-focus-ring` …), plus the type scale `--pochi-step--2` … `--pochi-step-5` (fluid `clamp()`, Utopia: 16px at 320px to 17px at 1240px; 0 is body text) and the unitless line heights `--pochi-leading-*` (body 1.8), and the font stacks `--pochi-font-ja` / `--pochi-font-en` / `--pochi-font-mono` (`base.css` picks ja or en by `:lang()` as `--pochi-font-base`); components use the semantic ones. Element defaults in `css/base.css` and `css/typography.css` (base layer); one file per component in `css/components/` (components layer); `css/utilities.css` is the last layer, so utilities need no `!important`. Shared looks used by several components sit before them in the components layer (`chip.css`, `section-heading.css`) so a component can override them at the same specificity. Breakpoints are 768px and 1200px in range syntax (`width < 768px`, `width >= 768px`); the exceptions are commented in `hero.css` and `nav.css` (the menu gives way to the drawer below 960px). Page layout is CSS Grid in `css/layout/shell.css`: `.l-container` (max width and page-edge gutter) wraps `.l-shell` with a modifier for the page type (`--list`, `--post`, `--single`, `--wide`, `--search`), which places `#contents`, `#sidebar-left`, `#sidebar` / `#sidebar-right` in named areas of a 12-column grid from 768px. The content comes first in the DOM; `order`, `.row` / `.col-*` / `.container-fluid` are stylelint errors.
- **CSS accessibility conventions**: the focus ring is defined once (`:focus-visible` in `base.css`); a component only moves it inward where it would be clipped. Hover-only effects go inside `@media (hover: hover)`. Transitions use the `--pochi-duration-*` tokens, which reduced motion sets to `0s`. The main controls use `--pochi-target-min` (44px). Anything drawn only with a background or a shadow needs a `@media (forced-colors: active)` fallback. Links in article text are underlined; a component link inside an article removes it in its own file.
- **Template accessibility conventions**: icons (`atoms/icon.html`) are `aria-hidden`; what they mean is in text or in the control's name. Cards (post list, search results, related posts) have one main link, the title, whose `::after` covers the card (`.post-card-link` in `article-list.css`); the only other links are the post list's tag chips, raised above the cover with `z-index: var(--pochi-z-raised)`. Give thumbnails `alt=""`. `atoms/picture.html` always writes `alt` (empty for decorative images). Render page content with `partial "atoms/content.html"`, not `.Content`, so task-list checkboxes get names. Markdown tables go through `_default/_markup/render-table.html` (a named, focusable `<section>` that scrolls sideways). Markdown headings go through `_default/_markup/render-heading.html`: the heading and a link to it (`.heading-anchor`, named after the heading) sit in a plain `div.heading-anchor-wrapper`, so the link is outside the heading and its name stays the heading's text. In tests and CSS, do not reach a heading's next element with `h2 + p` or `#id ~ p`; go through the wrapper. Menu links (top nav, side nav and footer) get `aria-current` from `helpers/menu_current.html` (`page` for the page itself, `true` for an entry it sits under, matched by URL). Put a partial's result in a variable before the tag and print the attribute with `{{ with $var }}`: a `{{ with partial … }}` inside a tag prints `ZgotmplZ` when it returns "". The `footer` menu (`organisms/footer.html`, and the side nav below the `main` menu) is left out whole when a site has none; `navigation.js` replaces the contents of `[data-pochi-footer]` and `#side-nav-option` after a PJAX swap, so put what depends on the page or its language inside them. The side nav is a modal `<dialog>` opened with `showModal()`; leave focus trapping, Escape and focus return to the browser. After a PJAX swap, `navigation.js` moves focus to the new h1 (not on back/forward) and reads the title out through `#pjax-announcer` (outside `.main-content`).
- **JS**: Hugo Pipes bundles all JS in `core/resources_js.html`. Entry point is `js/main.js` (initializes all modules on DOMContentLoaded). Other modules: `navigation.js` (PJAX), `scrollspy.js`, `archives-toggle.js`, `like-button.js`, `share-button.js`, `lightbox.js`, `ask.js` (the ask page, see README "Ask"). `graph.js` (with `graph-cosmos.js`) and `graph-year.js` (with `graph-cosmos.js`) are not in the bundle: `_default/graph.html` and `_default/year.html` load them, marked `data-pochi-page-script`, which `navigation.js` runs again after a swap. Only a theme change runs a View Transition, through `startPochiTransition(kind, update)` in `main.js`, which sets `<html data-vt="theme">` for `components/view-transitions.css` while it runs. Page changes (PJAX and full loads) swap at once, and list cards have no fade-in: both were removed because the motion made the main content seem to jump.
- **Vendor**: Fuse.js, Mark.js, modern-normalize are vendored under `assets/{js,css}/vendor/`. Managed via `scripts/vendor-sync.js` with integrity hashes in `VENDOR.lock.json`. Never edit vendored files directly.

### Dark mode

Semantic color tokens pick their light and dark values with `light-dark()`, which follows `color-scheme`: `light dark` on `:root` (the OS decides, also without JS), `light` / `dark` once the head script or the toggle puts the `light` / `dark` class on `<html>` (not `<body>`). Write per-theme colors as `light-dark()` tokens in `tokens.css`, not as `.dark` rules. Browsers without `light-dark()` get the light theme from an `@supports not` fallback and no toggle. The toggle cycles system → light → dark; `localStorage` key `pref-theme` holds `light` / `dark` and is absent for system (OS changes apply only then). The head script also puts the setting on `<html>` as `data-theme-pref`, which picks the toggle's icon; main.js sets the `theme-color` metas to the chosen theme.

### Search

Client-side via Fuse.js. Index served as `index.json` from Hugo's output (every regular page, with its `section`, and `untitled` when it has no title of its own and is named by `helpers/page_title.html`). Search form reads `data-index-url` attribute for the index URL.

Results are filled into the `#search-result-template` card in `_default/search.html` by `render()` in `main.js`: `${key}` takes a value, HTML-escaped, and `${isset key} … ${end}` (may span lines, not nested; for "else", give the template the opposite key too) is kept only when the value is truthy. A short is marked with the shorts section's title (the menu's name) and shows its publish date only, as on the shorts list. An untitled short's name is the start of its text, which the excerpt shows too, so its heading is for screen readers only, as on the shorts list: the text inside the title link is `u-visually-hidden`, not the link, whose `::after` still covers the card (`.post-title--hidden` takes away the gap above the date). With no text to show (an image only), the name stays visible.

### Shorts (`content/shorts/`)

Notes too small for a post, kept apart from the posts. A short needs only `publishDate` (and `draft`); the title is optional. The section stays out of `mainSections`, so the home page, archives, related posts and the home feed list posts only; shorts have their own list (`shorts/list.html`, a stream of full entries), page (`shorts/single.html`) and feed (`/shorts/index.xml`, whole text per item). Their JSON-LD is a `SocialMediaPosting`.

- **Page names**: a page may have no title, so name pages with `partial "helpers/page_title.html" .` (the title, else the start of the text, else "Post from <date>"), not `.Title`, wherever a name is printed: `<title>`, SNS cards, JSON-LD, breadcrumbs, the share button, feeds and the search index.
- **Feed names**: `helpers/document_title.html` (the site title on the home page, else "<page name> | <site title>") names the page's `<title>`, its feed's channel and the `<link rel="alternate">` to the feed alike; the channel description is the page's `head/description.html`. No feed says "Recent content in … on …".
- **Entries are not cards** (`molecules/short_entry.html`): the text is in full and may hold links, so nothing is stretched over it; the time is the link to the short's page. Every entry has a heading: the title when there is one, else the page name for screen readers only (`u-visually-hidden`).
- **Threads**: `thread: <id>` (the bundle name, `.File.ContentBaseName`) makes a short follow the short with that id, one level deep. `helpers/short_threads.html` (call it with `partialCached … site.Language.Lang`) finds the first shorts and the orphans (a `thread` naming no first short: shown on their own, with a `warnf`); `helpers/short_thread.html` gives a short's root and follow-ups. The list pages count first shorts only and fold the follow-ups into a `<details>` that opens and closes with no transition (the chevron flips at once). A short's page shows the whole thread, the short itself as the only h1 with `aria-current="true"` and the share button.
- **List heading**: `params.shorts.avatar` (else `params.profile.profileImage`), decorative (`alt=""`), beside the h1 and `params.profile.name`. Paged by `params.shorts.pagerSize`, else the site's `pagerSize`.
- **Times** are shown as written (`2006-01-02 15:04`, with the offset in the front matter), not in the build machine's zone: several shorts can share a day.
- Shorts have no likes, comments, table of contents or related posts; their like and comment keys (bundle name `index`) would collide.

### Home page (`home.html`)

A hub in one column (`l-shell--single`), no sidebars or pagination; the paged list of posts is the first main section's (`_default/list.html`). Its parts, each a `<section aria-labelledby>` named by its h2, in the order of what visitors come for (plan: `docs/plan/2026-12-12_home-redesign.md`): the intro (site title as the only h1, `params.description`, the `home` menu with the first link as the main action), the latest posts (`params.home.posts`, 5) and shorts (`params.home.shorts`, 3; first shorts with follow-ups folded, as in `shorts/list.html`), each ending with a link to the rest, then search and categories (`ByCount`), then `params.profile`. Items sit one heading level below their section: cards get `heading: "h3"` (`organisms/list_of_posts.html`), shorts `heading: "h3"` and `replyHeading: "h4"` (`molecules/short_entry.html`). `molecules/profile.html` prints no heading; its callers (the sidebars, the home page) give one. Styles are in `css/components/home.css`.

### Ask (`layout: ask`)

Like the graph, not an article: `molecules/ask.html` runs from edge to edge, so article and card styles do not reach it. `ask.js` sets `data-state` on `.ask` (`idle`, `waiting`, `answered`, `empty`) and `ask.css` lays the page out from it, with no motion between them. The question is shown once, in its field; the result's h2 holds the same words for screen readers and shows itself only while the field is edited. The status line is a live region: never `display: none`. Its colors are `--pochi-ask-*`; a new one needs its pair in `scripts/contrast-pairs.json`.

### Graph (`layout: graph`)

A site's knowledge graph (`data/graph/computed.json`, shape in README "Graph"): `helpers/graph_data.html` puts it in the page's language and `molecules/graph.html` renders the list of topics and writes the map's data to a fingerprinted file. `js/graph.js` draws it on a canvas and never moves the points. The canvas is `aria-hidden`: anything new on it must also be reachable through the buttons, the slider or the panel. There is no search field: the way to any point without the map is the topic's panel, so it lists all of the topic's points: the subjects as buttons, the posts as links with a button to the point (buttons alone while the reader picks where a way goes). Canvas cannot read tokens, so the script resolves `--pochi-graph-*` through an element inside `.graph` (where `graph.css` swaps in system colors for forced colors) and again when the theme changes. What lies over the map is a child of `.graph-view`: mark it `data-pochi-graph-cover` so that labels keep clear of it, and keep `room()` (what is left for the map) right when its place changes. A new token of the map needs its pair in `scripts/contrast-pairs.json`. The map shows one month (`clock`; the last is now): whatever draws or finds points goes through `isBorn()` / `isDrawn()` (the checkbox for similar posts' lines is not in them: it only leaves lines out of `strokeAll()`, and starts off on a phone), and selecting what is not there yet goes back to now. Moving parts stop by themselves and are left out with reduced motion.

The map has two looks (`params.graph.look`, `helpers/graph_look.html`): `graph.js` draws the plain one, `cyber`, which every look falls back to with forced colors; `cosmos` is `graph-cosmos.js` (put before `graph.js` in the same bundle; it registers itself in `window.__pochiGraphLooks` and draws through the `map` object `graph.js` hands it) and `graph-cosmos.css` (after `graph.css`). `_default/graph.html` bundles only the chosen one. What readers can do belongs in `graph.js`, for both looks; only how it looks goes into a look's files. `cosmos` keeps the lines and the names on canvases of their own and redraws them only when the view or the selection changes (`invalidate()`), while the points sparkle frame by frame (`wake()`). Its stones run up to white, so their rims (`--pochi-graph-rim-*`) carry the contrast; the lattice's lit panes stay away from the words (`WORDS`). `/page/graph/` of `example_site` has `cosmos`, `/page/graph-cyber/` has `cyber`.

### Year (`layout: year`)

A look back at a year on the graph (`helpers/year_data.html`, `molecules/year.html`, `js/graph-year.js`, `components/graph-year.css`). It is not the graph page with a filter: its map is a picture to watch, so `graph-year.js` is a second host of `graph-cosmos.js`, with only the parts of the `map` object that the look needs (`graph.js` is not loaded). When the look starts to use something new of `map`, give it to both; what only one of them has is optional there (`map.lead` leads the light while the figure is drawn). All of the replay is a function of one number, `clock` (ms from its start; each star's `born` is when it lights up), and the words over the map are made from it in `showWords()`. The old points and the lines go on the look's layer that is kept between frames (`strokeFocus`), so what moves with every frame belongs in `drawPassing()`.

The page tells what was written, never what was not: no "0 posts", no empty months, no topics that went quiet. A site's writer does more than the site knows.

### Markdown image size hints

Markdown images resolve through `layouts/_default/_markup/render-image.html` and
the `atoms/picture.html` partial. Authors can request a display size via the
Markdown title attribute using an `=` prefix:

- `![alt](image.jpg "=300x")` — width only (aspect ratio preserved via CSS `height: auto`)
- `![alt](image.jpg "=300x200")` — width and height
- `![alt](image.jpg "=x200")` — height only

When a size hint is present, the `<img>` `width` / `height` attributes and the
`<picture>` `sizes` attribute are set accordingly; otherwise the existing
responsive pipeline is untouched. Raw `<img width="...">` tags also work (via
`markup.goldmark.renderer.unsafe = true`), but they bypass the `<picture>`
AVIF/WebP generation.

### i18n

Translation strings in `i18n/ja.toml` and `i18n/en.toml`. Templates use `{{ T "key" }}`.

`head/head.html` lists `hreflang` alternates (plus `x-default`, the default language's version) only for a page's real translations, so a page in one language has none. The language switcher (`molecules/lang_switcher.html`) is different: without a translation it links to the other language's home.

### E2E tests (`tests/e2e/`)

Playwright tests using a custom fixture (`fixtures.js`) that auto-fails on uncaught `pageerror` and `console.error`; a test that expects one (an error response it mocks, which the browser reports as a failed load) lists it with `test.use({ allowedConsoleErrors: [/…/] })`. The fixture also mocks the like-counter API; the ask API (`/api/ask`, `params.ask.endpoint` of the example site) is mocked by the tests that send questions (`f-25-ask.spec.js`). Tests are prefixed: `p-*` for page-level, `f-*` for feature-level.

## Coding Conventions

- **Indentation**: 2 spaces
- **Template files**: kebab-case (e.g., `post-card.html`)
- **JS hooks**: use `data-pochi-*` attributes for JS selectors to avoid coupling with styling classes
- **Formatting**: Prettier with `prettier-plugin-go-template` for `.html`, plus SCSS/JS/YAML. A PostToolUse hook auto-runs `pnpm run format` after edits.
- **Commits**: imperative mood with scope (e.g., `fix(list): correct ellipsis wrap`)
- **PRs**: include before/after screenshots for UI changes

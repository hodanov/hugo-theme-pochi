// Pages audited by the a11y suite (axe and the landmark/heading outline).
// Ids are part of the baseline keys and snapshot names; renaming one means
// re-running `pnpm run a11y:update`. `viewport` is a width in
// tests/vrt/helpers.js VIEWPORTS (the project default is 1280); the 375px
// entries cover what only mobile shows (action bar, inline table of
// contents). `click` is a selector clicked after the page loads, to audit a
// state such as the open side nav.
module.exports = [
  { id: "home", path: "/" },
  { id: "home@375", path: "/", viewport: 375 },
  {
    id: "side-nav@375",
    path: "/",
    viewport: 375,
    click: "#menu-bar-btn",
    waitFor: "#side-nav",
  },
  // The posts list: what the home page was before it became a hub
  { id: "posts", path: "/posts/" },
  { id: "posts@375", path: "/posts/", viewport: 375 },
  { id: "posts-page-2", path: "/posts/page/2/" },
  { id: "post-toc", path: "/posts/p-03-with-toc/" },
  { id: "post-toc@375", path: "/posts/p-03-with-toc/", viewport: 375 },
  { id: "post-no-toc", path: "/posts/p-04-no-toc/" },
  { id: "about", path: "/page/about/" },
  { id: "ask", path: "/page/ask/" },
  { id: "graph", path: "/page/graph/", waitFor: "[data-ready]" },
  {
    id: "graph-topic-open@375",
    path: "/page/graph/",
    viewport: 375,
    click: ".graph-topic:first-of-type summary",
    waitFor: ".graph-topic[open] .graph-topic-show",
  },
  { id: "year", path: "/page/year/", waitFor: ".year[data-ready]" },
  {
    id: "year@375",
    path: "/page/year/",
    viewport: 375,
    waitFor: ".year[data-ready]",
  },
  { id: "ja-year", path: "/ja/page/year/", waitFor: ".year[data-ready]" },
  {
    id: "search",
    path: "/search/?q=TOC",
    waitFor: "#search-results .post-row",
  },
  { id: "archives", path: "/archives/" },
  { id: "tags", path: "/tags/" },
  { id: "tag", path: "/tags/alpha/" },
  { id: "404", path: "/404.html" },
  { id: "ja-home", path: "/ja/" },
  { id: "ja-post", path: "/ja/posts/p-01-sample-1/" },
  { id: "styleguide", path: "/ja/page/styleguide/" },
  { id: "shorts", path: "/shorts/" },
  { id: "shorts@375", path: "/shorts/", viewport: 375 },
  { id: "short", path: "/shorts/2026-01-01-0900/" },
  { id: "short-thread", path: "/shorts/2026-01-05-0900/" },
  {
    id: "shorts-thread-open",
    path: "/shorts/",
    click: "details.short-thread > summary",
    waitFor: "details.short-thread[open]",
  },
];

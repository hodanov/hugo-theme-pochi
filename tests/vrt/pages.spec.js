const { test, expect } = require("../e2e/fixtures");
const { VIEWPORTS, settle } = require("./helpers");

// Full-page shots. Shot keys are "<viewport width>-<theme>".
const ALL = ["375-light", "768-light", "1280-light", "375-dark", "1280-dark"];
const PAGES = [
  { id: "home", path: "/", shots: ALL },
  // The posts list: what the home page was before it became a hub
  {
    id: "posts",
    path: "/posts/",
    shots: ["375-light", "1280-light", "1280-dark"],
  },
  { id: "post-toc", path: "/posts/p-03-with-toc/", shots: ALL },
  { id: "about", path: "/page/about/", shots: ALL },
  {
    id: "ask",
    path: "/page/ask/",
    shots: ["375-light", "1280-light", "1280-dark"],
  },
  {
    id: "graph",
    path: "/page/graph/",
    waitFor: ".graph[data-ready]",
    shots: ["375-light", "1280-light", "375-dark", "1280-dark"],
  },
  // The same map in its other look
  {
    id: "graph-cyber",
    path: "/page/graph-cyber/",
    waitFor: ".graph[data-ready]",
    shots: ["1280-light", "1280-dark"],
  },
  // With reduced motion, as here, the year's figure is there from the start
  {
    id: "year",
    path: "/page/year/",
    waitFor: ".year[data-ready]",
    shots: ["375-light", "1280-light", "375-dark", "1280-dark"],
  },
  {
    id: "post-no-toc",
    path: "/posts/p-04-no-toc/",
    shots: ["375-light", "1280-light", "375-dark", "1280-dark"],
  },
  {
    id: "search",
    path: "/search/?q=TOC",
    waitFor: "#search-results .post-row",
    shots: ["375-light", "1280-light", "1280-dark"],
  },
  { id: "archives", path: "/archives/", shots: ["375-light", "1280-light"] },
  { id: "tag", path: "/tags/alpha/", shots: ["375-light", "1280-light"] },
  { id: "404", path: "/404.html", shots: ["375-light", "1280-light"] },
  { id: "ja-home", path: "/ja/", shots: ["375-light", "1280-light"] },
  {
    id: "shorts",
    path: "/shorts/",
    shots: ["375-light", "1280-light", "1280-dark"],
  },
  {
    id: "short",
    path: "/shorts/2026-01-03-1200/",
    shots: ["375-light", "1280-light"],
  },
  {
    id: "short-thread",
    path: "/shorts/2026-01-05-0900/",
    shots: ["375-light", "1280-light", "1280-dark"],
  },
];

for (const { id, path, waitFor, shots } of PAGES) {
  for (const shot of shots) {
    const [width, theme] = shot.split("-");
    test.describe(`${id} @${shot}`, () => {
      test.use({ viewport: VIEWPORTS[width], colorScheme: theme });

      test("matches baseline", async ({ page }) => {
        await page.goto(path);
        await settle(page, { theme, waitFor });
        await expect(page).toHaveScreenshot(`${id}-${shot}.png`, {
          fullPage: true,
        });
      });
    });
  }
}

// The ask page with an answer in it, from a mocked endpoint
// (params.ask.endpoint of the example site)
const ASK_ANSWER = {
  status: "answered",
  answer:
    "The table of contents is built from the headings [1]. A post without headings has none [2].\n\nIt sits beside the text on wide screens [1].",
  sources: [
    {
      n: 1,
      title: "P-03 With TOC",
      url: "/posts/p-03-with-toc/",
      section: "Section A",
      publishDate: "2024-05-03T09:00:00+09:00",
    },
    {
      n: 2,
      title: "P-04 No TOC",
      url: "/posts/p-04-no-toc/",
      section: "",
      publishDate: "2024-05-04T09:00:00+09:00",
    },
  ],
};

// No answer: the nearest posts instead
const ASK_EMPTY = {
  status: "not_found",
  related: ASK_ANSWER.sources,
};

for (const [id, reply, shot] of [
  ["ask-answer", ASK_ANSWER, "375-light"],
  ["ask-answer", ASK_ANSWER, "1280-light"],
  ["ask-answer", ASK_ANSWER, "1280-dark"],
  ["ask-empty", ASK_EMPTY, "375-light"],
  ["ask-empty", ASK_EMPTY, "1280-light"],
]) {
  const [width, theme] = shot.split("-");
  test.describe(`${id} @${shot}`, () => {
    test.use({ viewport: VIEWPORTS[width], colorScheme: theme });

    test("matches baseline", async ({ page }) => {
      await page.route("**/api/ask", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(reply),
        }),
      );
      await page.goto("/page/ask/");
      await page
        .locator("[data-pochi-ask-question]")
        .fill("How is the table of contents made?");
      await page.locator("[data-pochi-ask-form] [type=submit]").click();
      await settle(page, { theme, waitFor: ".ask-posts" });
      // The answer's heading has focus and the pointer is on the button;
      // neither the ring nor the hover is what is compared
      await page.evaluate(() => document.activeElement.blur());
      await page.mouse.move(0, 0);
      // Sending scrolls the answer up; back at the top, the fixed nav bar is
      // drawn where it belongs in the full-page shot
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page).toHaveScreenshot(`${id}-${shot}.png`, {
        fullPage: true,
      });
    });
  });
}

// The graph with a point selected: its connections stand out on the map and
// are listed in the panel
for (const shot of ["375-light", "1280-light", "1280-dark"]) {
  const [width, theme] = shot.split("-");
  test.describe(`graph-selected @${shot}`, () => {
    test.use({
      viewport: VIEWPORTS[width],
      colorScheme: theme,
      reducedMotion: "reduce", // the view moves to the point at once
    });

    test("matches baseline", async ({ page }) => {
      await page.goto("/page/graph/");
      await settle(page, { theme, waitFor: ".graph[data-ready]" });
      const topic = page.locator(".graph-topic").nth(1);
      await topic.locator("summary").click();
      await topic.locator(".graph-topic-show").click();
      await page
        .getByRole("button", { name: "Show on the map: Post With TOC" })
        .click();
      await topic.locator("summary").click();
      await expect(page.locator(".graph-panel h2")).toHaveText("Post With TOC");
      await page.evaluate(() => document.activeElement.blur());
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page).toHaveScreenshot(`graph-selected-${shot}.png`, {
        fullPage: true,
      });
    });
  });
}

// A topic in the panel: its subjects and its posts
for (const shot of ["375-light", "1280-dark"]) {
  const [width, theme] = shot.split("-");
  test.describe(`graph-topic @${shot}`, () => {
    test.use({
      viewport: VIEWPORTS[width],
      colorScheme: theme,
      reducedMotion: "reduce",
    });

    test("matches baseline", async ({ page }) => {
      await page.goto("/page/graph/");
      await settle(page, { theme, waitFor: ".graph[data-ready]" });
      const topic = page.locator(".graph-topic").nth(1);
      await topic.locator("summary").click();
      await topic.locator(".graph-topic-show").click();
      await expect(page.locator(".graph-panel .graph-fold")).toBeVisible();
      await page.evaluate(() => document.activeElement.blur());
      await expect(page.locator(".graph-panel")).toHaveScreenshot(
        `graph-topic-${shot}.png`,
      );
    });
  });
}

// The map as it was before the last posts
for (const theme of ["light", "dark"]) {
  test.describe(`graph-years @1280-${theme}`, () => {
    test.use({ viewport: VIEWPORTS[1280], colorScheme: theme });

    test("matches baseline", async ({ page }) => {
      await page.goto("/page/graph/");
      await settle(page, { theme, waitFor: ".graph[data-ready]" });
      await page.locator("[data-pochi-graph-years]").fill(String(2024 * 12));
      await page.evaluate(() => document.activeElement.blur());
      await expect(page).toHaveScreenshot(`graph-years-1280-${theme}.png`);
    });
  });
}

// Forced colors (Windows high contrast) replace backgrounds and shadows with
// system colors, so anything drawn only with them must have another cue.
const FORCED = [
  { id: "post-toc", path: "/posts/p-03-with-toc/", width: "1280" },
  { id: "home", path: "/", width: "375" },
  { id: "shorts", path: "/shorts/", width: "375" },
  {
    id: "graph",
    path: "/page/graph/",
    width: "1280",
    waitFor: ".graph[data-ready]",
  },
  {
    id: "year",
    path: "/page/year/",
    width: "1280",
    waitFor: ".year[data-ready]",
  },
];

for (const { id, path, width, waitFor } of FORCED) {
  test.describe(`${id} @${width}-forced`, () => {
    test.use({ viewport: VIEWPORTS[width], forcedColors: "active" });

    test("matches baseline", async ({ page }) => {
      await page.goto(path);
      await settle(page, { theme: "light", waitFor });
      // Playwright 1.65 (Chromium 158) drops forced-colors emulation on
      // full-page captures (microsoft/playwright#44041). Grow the viewport to
      // the page height and take a viewport shot instead; go back to
      // fullPage once that is fixed upstream.
      const height = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
      await page.setViewportSize({ width: VIEWPORTS[width].width, height });
      await page.emulateMedia({ forcedColors: "active" });
      await expect(page).toHaveScreenshot(`${id}-${width}-forced.png`);
    });
  });
}

const { test, expect } = require("./fixtures");

// The knowledge graph page (layouts/_default/graph.html, js/graph.js) with
// the example site's data/graph/computed.json: 22 nodes in 4 topics.
const PAGE = "/page/graph/";
const panel = (page) => page.locator("[data-pochi-graph-panel]");
const ready = (page) =>
  expect(page.locator("[data-pochi-graph]")).toHaveAttribute(
    "data-ready",
    "true",
  );

async function open(page, path = PAGE) {
  await page.goto(path);
  await ready(page);
}

async function find(page, text) {
  await page.getByRole("searchbox", { name: /Find a post/ }).fill(text);
}

async function pick(page, text) {
  await find(page, text);
  await page.keyboard.press("Enter");
  await expect(panel(page).getByRole("heading", { level: 2 })).toBeFocused();
}

// What is drawn: how many pixels are not transparent
const drawn = (page) =>
  page.locator(".graph-stage canvas").evaluate((c) => {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });

test("F-27: the map is drawn, and is hidden from assistive technology", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator(".graph-stage canvas")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await expect.poll(() => drawn(page)).toBeGreaterThan(1000);
  await expect(page.locator(".graph-hud")).toHaveText(
    /NODE\s+22\s+· EDGE\s+28\s+· TOPIC\s+4/,
  );
});

test("F-27: the topics list every node, with links to the posts", async ({
  page,
}) => {
  await open(page);
  const topics = page.locator(".graph-topic");
  await expect(topics).toHaveCount(4);
  await expect(page.locator(".graph-posts a, .graph-subjects li")).toHaveCount(
    22,
  );
  await topics.first().locator("summary").click();
  await expect(
    topics.first().getByRole("link", { name: "Post With TOC" }),
  ).toHaveAttribute("href", "/posts/p-03-with-toc/");
});

test("F-27: finding a point shows what it connects to, by kind", async ({
  page,
}) => {
  await open(page);
  await pick(page, "with toc");
  const p = panel(page);
  await expect(p.getByRole("heading", { level: 2 })).toHaveText(
    "Post With TOC",
  );
  await expect(p.getByRole("link", { name: "Read it" })).toHaveAttribute(
    "href",
    "/posts/p-03-with-toc/",
  );
  const about = p.getByRole("list", { name: "Mainly about" });
  await expect(about.getByRole("button")).toHaveText([
    "Hugo",
    "Table of contents",
  ]);
  // The edge points from the newer post, so here it is read backwards
  await expect(
    p.getByRole("list", { name: "Revisited by" }).getByRole("button"),
  ).toHaveText(["Post Without TOC"]);
  await expect(page.locator("[data-pochi-graph-status]")).toHaveText(
    "Post With TOC selected, 3 connections",
  );
});

test("F-27: the keyboard moves along the connections, and Esc clears", async ({
  page,
}) => {
  await open(page);
  await pick(page, "with toc");
  const p = panel(page);
  await p.getByRole("button", { name: "Table of contents" }).focus();
  await page.keyboard.press("Enter");
  const heading = p.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("Table of contents");
  await expect(heading).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(p.locator(".graph-help")).toBeVisible();
  await expect(page.getByRole("searchbox")).toBeFocused();
});

test("F-27: a search with no match says so", async ({ page }) => {
  await open(page);
  await find(page, "zzz");
  await expect(page.locator("[data-pochi-graph-status]")).toHaveText(
    "Nothing found",
  );
  await expect(page.locator("[data-pochi-graph-results]")).toHaveText(
    "Nothing found",
  );
  await page.keyboard.press("Enter");
  await expect(panel(page).locator(".graph-help")).toBeVisible();
});

test("F-27: the way between two points is listed step by step", async ({
  page,
}) => {
  await open(page);
  await pick(page, "Sample Post One");
  const p = panel(page);
  await p.getByRole("button", { name: "Find a way from here" }).click();
  await expect(p).toContainText("From Sample Post One: now select");
  await pick(page, "Pagination Post 5");
  await expect(p.getByRole("heading", { level: 2 })).toHaveText(
    "From Sample Post One to Pagination Post 5",
  );
  await expect(p.locator(".graph-path button")).toHaveText([
    "Sample Post One",
    "Hugo",
    "Pagination Post 5",
  ]);
});

test("F-27: no way between parts that do not connect", async ({ page }) => {
  await open(page);
  await pick(page, "Sample Post One");
  const p = panel(page);
  await p.getByRole("button", { name: "Find a way from here" }).click();
  await pick(page, "A short on its own");
  await expect(p).toContainText("No way was found");
});

test("F-27: without the similar lines, they are not connections", async ({
  page,
}) => {
  await open(page);
  await pick(page, "Image Size");
  const similar = panel(page).getByRole("list", { name: "Similar" });
  await expect(similar).toBeVisible();
  await page.getByRole("checkbox", { name: /similar/ }).uncheck();
  await expect(similar).toHaveCount(0);
});

test("F-27: a click on a point selects it, a drag moves the map", async ({
  page,
}) => {
  // Without the animation the view is in place at once
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.locator(".graph-stage").scrollIntoViewIfNeeded();
  await pick(page, "Lightbox");
  // The point found is brought to the middle of the stage. Esc moves focus,
  // and with it the page: measure after that.
  await page.keyboard.press("Escape");
  await page.locator(".graph-stage").scrollIntoViewIfNeeded();
  const box = await page.locator(".graph-stage canvas").boundingBox();
  const at = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(...at);
  const heading = panel(page).getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("Lightbox Test");
  // The point goes with the map: it is not in the middle any more, but
  // where it was dragged to
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + 90, at[1] + 60, { steps: 4 });
  await page.mouse.up();
  await expect(heading).toHaveText("Lightbox Test");
  await page.mouse.click(...at);
  await expect(heading).toHaveCount(0);
  await page.mouse.click(at[0] + 90, at[1] + 60);
  await expect(heading).toHaveText("Lightbox Test");
});

test("F-27: a topic is shown on the map from the list", async ({ page }) => {
  await open(page);
  const topic = page.locator(".graph-topic").nth(1);
  await topic.locator("summary").click();
  await topic.getByRole("button", { name: "Show on the map: Paging" }).click();
  const heading = panel(page).getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("Paging");
  await expect(heading).toBeFocused();
});

test("F-27: the page works when reached by a link, twice", async ({ page }) => {
  await page.goto("/page/about/");
  for (let i = 0; i < 2; i++) {
    // The styles are there as soon as the page is
    const position = await page.evaluate(async (url) => {
      await window.__pochiNavigate(url);
      const stage = document.querySelector(".graph-stage canvas");
      return getComputedStyle(stage).position;
    }, PAGE);
    expect(position).toBe("absolute");
    await ready(page);
    await pick(page, "with toc");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("searchbox")).toBeFocused();
    await page.evaluate(() => window.__pochiNavigate("/page/about/"));
    await expect(page.locator("[data-pochi-graph]")).toHaveCount(0);
  }
});

test("F-27: its script and styles are loaded on this page only", async ({
  page,
}) => {
  const own = page.locator(
    'script[src*="/js/graph"], link[href*="/css/graph"]',
  );
  await page.goto("/page/about/");
  await expect(own).toHaveCount(0);
  await open(page);
  await expect(own).toHaveCount(2);
});

test("F-27: the Japanese page uses the Japanese labels", async ({ page }) => {
  await open(page, "/ja/page/graph/");
  await expect(page.locator(".graph-topic h3").first()).toHaveText(
    "目次と見出し",
  );
  await expect(page.locator(".graph-subjects").first()).toContainText("目次");
});

test.describe("when the data cannot be loaded", () => {
  test.use({ allowedConsoleErrors: [/Failed to load resource/] });

  test("F-27: the page says so, and the list is still there", async ({
    page,
  }) => {
    await page.route("**/graph/map.*.json", (r) => r.fulfill({ status: 500 }));
    await page.goto(PAGE);
    await expect(panel(page)).toContainText("could not be loaded");
    await expect(page.locator(".graph-topic")).toHaveCount(4);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("F-27: the map is not shown, the list is", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator(".graph-app")).toBeHidden();
    await expect(page.locator(".graph noscript p")).toBeVisible();
    await expect(page.locator(".graph-topic").first()).toBeVisible();
  });
});

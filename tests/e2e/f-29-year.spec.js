const { test, expect } = require("./fixtures");

// The look back at a year (layouts/_default/year.html, js/graph-year.js) with
// the example site's data/years/2024/map.json: 13 posts from January to June,
// 6 subjects.
const PAGE = "/page/year/";
const year = (page) => page.locator("[data-pochi-year]");
const ready = (page) =>
  expect(year(page)).toHaveAttribute("data-ready", "true");
const position = (page) => page.getByLabel("Place in the replay");
const now = (page) => page.locator("[data-pochi-year-now]");
const count = (page) => page.locator("[data-pochi-year-count]");
const card = (page) => page.locator("[data-pochi-year-card]");
const player = (page) => page.locator("[data-pochi-year-play]");

async function open(page, path = PAGE) {
  await page.goto(path);
  await ready(page);
}

// How much of the canvas is not transparent
const drawn = (page) =>
  page.locator(".graph-stage canvas").evaluate((c) => {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });

test("F-29: nothing plays until the reader starts it", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "2024 in Review",
  );
  await expect(count(page)).toHaveText("Post 13 · New subjects 5");
  await expect(player(page)).toHaveText("Play 2024");
  await page.waitForTimeout(600);
  await expect(position(page)).toHaveValue("0");
  await expect(page.locator(".graph-stage canvas")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
});

test("F-29: the year is played, paused and ends in its figure", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2025-01-02T12:00:00Z") });
  // Not each frame on the way: that takes many times as long. A frame moves
  // the replay by 100 ms at most.
  const pass = async (ms) => {
    for (let at = 0; at < ms; at += 100) await page.clock.runFor(100);
  };
  await page.goto(PAGE);
  await ready(page);
  await page.clock.pauseAt(new Date("2025-01-02T13:00:00Z"));
  await player(page).click();
  await pass(900);
  await expect(now(page)).toHaveText("January");
  // The month takes the title's place for the eye only
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "2024 in Review",
  );
  await expect(page.locator(".year-lit li").first()).toContainText(
    "Sample Post One",
  );
  await player(page).click();
  await expect(player(page)).toHaveText("Go on");
  const paused = await position(page).inputValue();
  await pass(1000);
  await expect(position(page)).toHaveValue(paused);
  await player(page).click();
  await pass(21000);
  await expect(now(page)).toHaveText("The 2024 constellation");
  await expect(page.locator(".year-headline")).toHaveText(
    "The year the posts got a table of contents",
  );
  await expect(page.locator("[data-pochi-year-status]")).toHaveText(
    "The 2024 constellation The year the posts got a table of contents",
  );
  await expect(player(page)).toHaveText("Play again");
});

test("F-29: what was not written is not told", async ({ page }) => {
  await open(page);
  await expect(page.locator(".year-written h3")).toHaveText([
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
  ]);
  await expect(year(page)).not.toContainText(/\b0\b/);
});

test("F-29: the slider goes through the posts, one a step", async ({
  page,
}) => {
  await open(page);
  await position(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(position(page)).toHaveAttribute(
    "aria-valuetext",
    "March · 3 so far",
  );
  const few = await drawn(page);
  await page.keyboard.press("End");
  await expect(position(page)).toHaveAttribute(
    "aria-valuetext",
    "The 2024 constellation · Post 13 · New subjects 5",
  );
  await expect.poll(() => drawn(page)).toBeGreaterThan(few);
  await page.keyboard.press("Home");
  await expect(now(page)).toBeHidden();
});

test("F-29: a part of the text and a topic show their stars", async ({
  page,
}) => {
  await open(page);
  // Only the parts that link to posts of the year have the button
  const shows = page.locator(".year-text").getByRole("button");
  await expect(shows).toHaveCount(2);
  const text = page.getByRole("button", {
    name: "Show its stars: Headings led the way",
  });
  await text.click();
  await expect(text).toHaveAttribute("aria-pressed", "true");
  await expect(count(page)).toHaveText("Headings led the way");
  await expect(page.locator("[data-pochi-year-status]")).toHaveText(
    "Headings led the way · 2",
  );
  await expect(page.locator(".graph-stage")).toBeInViewport();
  const topic = page.getByRole("button", {
    name: "Show its stars: Paging in 2024",
  });
  await topic.click();
  await expect(text).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-pochi-year-status]")).toHaveText(
    "Paging in 2024 · 5",
  );
  // The same button again brings the others back
  await topic.click();
  await expect(topic).toHaveAttribute("aria-pressed", "false");
  await expect(count(page)).toHaveText("Post 13 · New subjects 5");
});

test("F-29: a star opens a card with its post", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const stage = await page.locator(".graph-stage").boundingBox();
  // Somewhere in the middle there is a star
  await expect(async () => {
    for (let y = 0.2; y < 0.7; y += 0.04) {
      for (let x = 0.1; x < 0.9; x += 0.03) {
        await page.mouse.click(
          stage.x + stage.width * x,
          stage.y + stage.height * y,
        );
        if (await card(page).isVisible()) return;
      }
    }
    throw new Error("no star");
  }).toPass();
  await expect(card(page).getByRole("link", { name: "Read it" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page)).toBeHidden();
});

test("F-29: with reduced motion the figure is there at once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(player(page)).toBeHidden();
  await expect(now(page)).toHaveText("The 2024 constellation");
  await expect(position(page)).toHaveValue("14");
  await position(page).focus();
  await page.keyboard.press("Home");
  await expect(count(page)).toHaveText("Post 13 · New subjects 5");
});

test("F-29: Japanese titles and links where there are translations", async ({
  page,
}) => {
  await open(page, "/ja/page/year/");
  const written = page.locator(".year-written");
  await expect(
    written.getByRole("link", { name: "サンプル記事1" }),
  ).toHaveAttribute("href", "/ja/posts/p-01-sample-1/");
  const other = written.getByRole("link", { name: "Post With TOC" });
  await expect(other).toHaveAttribute("lang", "en");
  await expect(other).toHaveAttribute("hreflang", "en");
  await expect(written.locator("h3").first()).toHaveText("1月");
  await expect(player(page)).toHaveText("2024年を再生する");
  // The text links to a translation, and to a post that has none
  await expect(
    page.locator(".year-text").getByRole("button", { name: /^星で見る/ }),
  ).toHaveCount(2);
});

test("F-29: without a copy of the year's graph the site's own is used", async ({
  page,
}) => {
  // The copy names a topic as it was then; the site's graph has "Paging"
  await open(page);
  await expect(page.locator(".year-topic").first()).toHaveText(
    "Paging in 2024",
  );
  // A year of a single post, and no headline
  await open(page, "/page/year-2023/");
  await expect(count(page)).toHaveText(/^Post 1 /);
  await expect(page.locator("#year-text")).toHaveText(
    "What kind of year it was",
  );
  await expect(page.locator(".year-topics")).toHaveCount(0);
  await position(page).focus();
  await page.keyboard.press("End");
  await expect(now(page)).toHaveText("The 2023 constellation");
});

test("F-29: it works after a PJAX visit, beside the graph page", async ({
  page,
}) => {
  await open(page);
  for (const [path, root] of [
    ["/page/graph/", "[data-pochi-graph]"],
    [PAGE, "[data-pochi-year]"],
  ]) {
    await page.evaluate((url) => window.__pochiNavigate(url), path);
    await expect(page.locator(root)).toHaveAttribute("data-ready", "true");
    await expect.poll(() => drawn(page)).toBeGreaterThan(10);
  }
  await player(page).click();
  await expect(now(page)).toHaveText("January");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("F-29: the text and the lists are there", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator(".graph-stage")).toBeHidden();
    await expect(page.locator(".graph-under")).toBeHidden();
    await expect(count(page)).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "The year the posts got a table of contents",
      }),
    ).toBeVisible();
    await expect(page.locator(".year-written li")).toHaveCount(13);
    await expect(page.locator(".year-topics li")).toHaveCount(3);
  });
});

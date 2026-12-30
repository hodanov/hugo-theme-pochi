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

const heading2 = (page) => panel(page).getByRole("heading", { level: 2 });
const surprise = (page) => page.locator("[data-pochi-graph-surprise]");
const years = (page) => page.locator("[data-pochi-graph-years]");

// A point by part of its name (all of it first), the way that needs no map:
// its topic in the list, then the point in the panel. By the keyboard only.
async function pick(page, text) {
  const topic = await page.evaluate((wanted) => {
    const names = Array.from(
      document.querySelectorAll(".graph-subjects li, .graph-posts a"),
    );
    const fold = (node) => node.textContent.trim().toLowerCase();
    const found =
      names.find((node) => fold(node) === wanted) ||
      names.find((node) => fold(node).includes(wanted));
    const details = found.closest(".graph-topic");
    details.open = true;
    return Array.from(document.querySelectorAll(".graph-topic")).indexOf(
      details,
    );
  }, text.toLowerCase());
  await page.locator(".graph-topic-show").nth(topic).focus();
  await page.keyboard.press("Enter");
  await expect(heading2(page)).toBeFocused();
  // On a phone the subjects are folded
  const folded = panel(page).locator(".graph-fold:not([open]) summary");
  if (await folded.count()) {
    await folded.focus();
    await page.keyboard.press("Enter");
  }
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Each starts with its name: a subject's is the button, a post's a link
  const points = panel(page).locator(".graph-members li > :first-child");
  const exact = points.filter({ hasText: new RegExp(`^${escaped}$`, "i") });
  const all = (await exact.count()) ? exact : points.filter({ hasText: text });
  const name = await all.first().textContent();
  await all.first().locator("..").getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(heading2(page)).toContainText(name);
  await expect(heading2(page)).toBeFocused();
}

// A topic of the list by its name: the order is by freshness
const topicNamed = (page, name) =>
  page.locator(".graph-topic").filter({
    has: page.getByRole("heading", { level: 3, name, exact: true }),
  });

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

// How many frames the page asks for in this long
const frames = (page, ms = 500) =>
  page.evaluate(async (wait) => {
    const ask = window.requestAnimationFrame;
    let n = 0;
    window.requestAnimationFrame = (fn) => {
      n++;
      return ask.call(window, fn);
    };
    await new Promise((done) => setTimeout(done, wait));
    window.requestAnimationFrame = ask;
    return n;
  }, ms);

test("F-27: the site picks the look, and a page has only its own", async ({
  page,
}) => {
  const graph = page.locator("[data-pochi-graph]");
  const still = page.getByRole("button", { name: "Stop the sparkle" });
  await open(page);
  await expect(graph).toHaveAttribute("data-look", "cosmos");
  await expect(graph).toHaveAttribute("data-cosmos", "gems");
  await expect(still).toBeVisible();
  // The theme changes the ground and the points
  await page.locator("#theme-toggle-switch").click(); // system to light
  await page.locator("#theme-toggle-switch").click(); // light to dark
  await expect(graph).toHaveAttribute("data-cosmos", "stars");
  // From one look to the other without a full load, and back
  for (const [path, look] of [
    ["/page/graph-cyber/", "cyber"],
    [PAGE, "cosmos"],
  ]) {
    await page.evaluate((url) => window.__pochiNavigate(url), path);
    await expect(graph).toHaveAttribute("data-look", look);
    await ready(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(1000);
    await expect(page.locator(".graph-ground")).toHaveCount(
      look === "cosmos" ? 1 : 0,
    );
    await expect(still).toHaveCount(look === "cosmos" ? 1 : 0);
  }
  await page.goto("/page/graph-cyber/");
  await ready(page);
  expect(await page.evaluate(() => window.__pochiGraphLooks)).toBe(undefined);
  await expect.poll(() => frames(page, 200)).toBe(0);
});

test("F-27: the sparkle can be stopped", async ({ page }) => {
  await open(page);
  expect(await frames(page)).toBeGreaterThan(5);
  const still = page.getByRole("button", { name: "Stop the sparkle" });
  const size = await still.boundingBox();
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
  await still.focus();
  await page.keyboard.press("Enter");
  await expect(still).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => frames(page, 200)).toBe(0);
  await page.keyboard.press("Enter");
  await expect(still).toHaveAttribute("aria-pressed", "false");
  expect(await frames(page)).toBeGreaterThan(5);
});

test("F-27: left alone, the sparkle stops until the page is used", async ({
  page,
}) => {
  await page.clock.install();
  await open(page);
  // Frames are the clock's: count the drawings instead
  const counted = () => page.evaluate(() => window.__drawings);
  await page.evaluate(() => {
    const own = CanvasRenderingContext2D.prototype.clearRect;
    window.__drawings = 0;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      window.__drawings++;
      return own.apply(this, args);
    };
  });
  await page.clock.runFor(1000);
  expect(await counted()).toBeGreaterThan(5);
  await page.clock.fastForward(30000);
  await page.clock.runFor(6000); // it dies down
  const rest = await counted();
  await page.clock.runFor(1000);
  expect(await counted()).toBe(rest);
  await page.keyboard.press("Shift");
  await page.clock.runFor(1000);
  expect(await counted()).toBeGreaterThan(rest + 5);
});

test("F-27: with reduced motion nothing moves by itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(
    page.getByRole("button", { name: "Stop the sparkle" }),
  ).toBeHidden();
  await expect.poll(() => frames(page, 200)).toBe(0);
  await page.mouse.move(600, 400);
  await page.mouse.move(700, 450);
  await expect.poll(() => frames(page, 200)).toBe(0);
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
  const topic = topicNamed(page, "Headings and contents");
  await topic.locator("summary").click();
  await expect(
    topic.getByRole("link", { name: "Post With TOC" }),
  ).toHaveAttribute("href", "/posts/p-03-with-toc/");
});

test("F-27: topics come with the ones written about lately first, dated", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator(".graph-topic h3")).toHaveText([
    "Paging",
    "Headings and contents",
    "Parts of a post",
    "Shorts",
  ]);
  await expect(
    topicNamed(page, "Headings and contents").locator(".graph-period"),
  ).toHaveText("Posts: 5 · 2023–2024");
  await expect(topicNamed(page, "Shorts").locator(".graph-period")).toHaveText(
    "Posts: 2 · 2026",
  );
  // A subject says it too, in the panel
  await pick(page, "hugo");
  await expect(panel(page).locator(".graph-meta")).toContainText(/Posts: \d/);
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
    "“Post With TOC” selected, 3 connections",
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
  await expect(p).toBeHidden();
  await expect(surprise(page)).toBeFocused();
});

test("F-27: the cross closes the panel and clears the selection", async ({
  page,
}) => {
  await open(page);
  await pick(page, "with toc");
  const close = panel(page).getByRole("button", { name: "Close" });
  const box = await close.boundingBox();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(panel(page)).toBeHidden();
  await expect(surprise(page)).toBeFocused();
});

test("F-27: a post by chance opens, another one each time", async ({
  page,
}) => {
  await open(page);
  let before = "";
  for (let i = 0; i < 3; i++) {
    await surprise(page).click();
    await expect(heading2(page)).not.toHaveText(before);
    before = await heading2(page).textContent();
    await expect(
      panel(page).getByRole("link", { name: /^Read it/ }),
    ).toBeVisible();
    // Pressing it again needs no way back
    await expect(surprise(page)).toBeFocused();
  }
});

test("F-27: where to go can be left to chance", async ({ page }) => {
  await open(page);
  await pick(page, "Sample Post One");
  await panel(page)
    .getByRole("button", { name: "Find a way from here" })
    .click();
  await surprise(page).click();
  await expect(heading2(page)).toHaveText(/^From “Sample Post One” to “.+”$/);
});

test("F-27: the slider takes the map back through the years", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(years(page)).toHaveAttribute("aria-valuetext", /Posts: 16$/);
  const now = await drawn(page);
  await years(page).focus();
  await page.keyboard.press("Home");
  await expect(years(page)).toHaveAttribute(
    "aria-valuetext",
    /^[A-Z][a-z]{2} \d{4} · Posts: \d$/,
  );
  await expect.poll(() => drawn(page)).toBeLessThan(now);
  // What was not there yet comes back when it is picked
  await pick(page, "A short on its own");
  await expect(years(page)).toHaveAttribute("aria-valuetext", /Posts: 16$/);
  // …and what goes with the years is not selected any more
  await years(page).focus();
  await page.keyboard.press("Home");
  await expect(panel(page)).toBeHidden();
});

test("F-27: the years go by when the page opens, and on a button", async ({
  page,
}) => {
  await page.clock.install();
  // Not each frame on the way: that takes many times as long
  const pass = async (ms) => {
    await page.clock.fastForward(ms);
    await page.clock.runFor(50);
  };
  await page.goto(PAGE);
  await ready(page);
  const all = /Posts: 16$/;
  await pass(200);
  await expect(years(page)).not.toHaveAttribute("aria-valuetext", all);
  await pass(3000);
  await expect(years(page)).toHaveAttribute("aria-valuetext", all);
  await page.getByRole("button", { name: "Play the years" }).click();
  await pass(1000);
  await expect(years(page)).not.toHaveAttribute("aria-valuetext", all);
  await page.getByRole("button", { name: "Pause" }).click();
  const paused = await years(page).getAttribute("aria-valuetext");
  await pass(1000);
  await expect(years(page)).toHaveAttribute("aria-valuetext", paused);
  await page.getByRole("button", { name: "Play the years" }).click();
  await pass(9500);
  await expect(years(page)).toHaveAttribute("aria-valuetext", all);
});

test("F-27: a topic's name on the map opens the topic", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Where the names are drawn, without the lines around them
  await page.addInitScript(() => {
    const own = CanvasRenderingContext2D.prototype.fillText;
    window.__names = {};
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
      window.__names[text] = [x + this.measureText(text).width / 2, y - 4];
      return own.call(this, text, x, y);
    };
  });
  for (const path of [PAGE, "/page/graph-cyber/"]) {
    await open(page, path);
    await expect
      .poll(() => page.evaluate(() => window.__names["Paging"]))
      .toBeTruthy();
    const [x, y] = await page.evaluate(() => window.__names["Paging"]);
    const stage = await page.locator(".graph-stage").boundingBox();
    await page.mouse.click(stage.x + x, stage.y + y);
    await expect(heading2(page)).toHaveText("Paging");
  }
});

test("F-27: the way between two points is listed step by step", async ({
  page,
}) => {
  await open(page);
  await pick(page, "Sample Post One");
  const p = panel(page);
  await p.getByRole("button", { name: "Find a way from here" }).click();
  // The name is apart from the sentence around it
  await expect(heading2(page)).toHaveText("Select where to go");
  await expect(p).toContainText("Starting from “Sample Post One”.");
  await pick(page, "Pagination Post 5");
  await expect(p.getByRole("heading", { level: 2 })).toHaveText(
    "From “Sample Post One” to “Pagination Post 5”",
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

test("F-27: the lines between similar posts can be left out, and only they", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const lines = page.getByRole("checkbox", { name: /similar/ });
  const key = page.locator(".graph-legend [data-key=similar]");
  await expect(lines).toBeChecked();
  await expect(key).toBeVisible();
  const all = await drawn(page);
  await lines.uncheck();
  await expect.poll(() => drawn(page)).toBeLessThan(all);
  await expect(key).toBeHidden();
  // What a post is similar to is still told
  await pick(page, "Image Size");
  await expect(
    panel(page).getByRole("list", { name: "Similar" }),
  ).toBeVisible();
});

test("F-27: on a phone the lines between similar posts start left out", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const lines = page.getByRole("checkbox", { name: /similar/ });
  await expect(lines).not.toBeChecked();
  await pick(page, "Image Size");
  await expect(
    panel(page).getByRole("list", { name: "Similar" }),
  ).toBeVisible();
  // The reader's choice is not undone by turning the phone
  await lines.check();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(lines).toBeChecked();
});

test("F-27: a topic's posts are apart from its subjects, to be read at once", async ({
  page,
}) => {
  await open(page);
  const topic = topicNamed(page, "Headings and contents");
  await topic.locator("summary").click();
  await topic.locator(".graph-topic-show").click();
  const p = panel(page);
  const posts = p.getByRole("list", { name: "Post", exact: true });
  const subjects = p.getByRole("list", { name: "Subject", exact: true });
  await expect(posts.getByRole("listitem")).toHaveCount(5);
  await expect(subjects.getByRole("link")).toHaveCount(0);
  await expect(subjects.getByRole("button", { name: "Hugo" })).toBeVisible();
  // The newest first
  const dates = await posts.locator("time").allTextContents();
  expect(dates).toEqual([...dates].sort().reverse());
  // To its point…
  await posts
    .getByRole("button", { name: "Show on the map: Post With TOC" })
    .click();
  await expect(heading2(page)).toHaveText("Post With TOC");
  // …and back, to the post itself
  await p.getByRole("button", { name: "Headings and contents" }).click();
  await posts.getByRole("link", { name: "Post With TOC" }).click();
  await expect(page).toHaveURL(/\/posts\/p-03-with-toc\/$/);
});

test("F-27: on a phone a topic's subjects start folded", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const topic = topicNamed(page, "Headings and contents");
  await topic.locator("summary").click();
  await topic.locator(".graph-topic-show").click();
  const p = panel(page);
  await expect(p.getByRole("link", { name: "Post With TOC" })).toBeVisible();
  await expect(p.getByRole("button", { name: "Hugo" })).toBeHidden();
  await p.locator(".graph-fold summary").click();
  await p.getByRole("button", { name: "Hugo" }).click();
  await expect(heading2(page)).toHaveText("Hugo");
});

test("F-27: a topic's posts are where to go while a way is looked for", async ({
  page,
}) => {
  await open(page);
  await pick(page, "Sample Post One");
  const p = panel(page);
  await p.getByRole("button", { name: "Find a way from here" }).click();
  await p.getByRole("button", { name: "Paging" }).click();
  await expect(p.getByRole("link")).toHaveCount(0);
  await p.getByRole("button", { name: "Pagination Post 5" }).click();
  await expect(heading2(page)).toHaveText(
    "From “Sample Post One” to “Pagination Post 5”",
  );
});

// The middle of what the head, the panel and the legend leave of the map at
// 1280px: where a point that was found is brought to
async function middle(page) {
  const box = (selector) => page.locator(selector).boundingBox();
  const [stage, head, side, under] = await Promise.all(
    [".graph-stage", ".graph-head", ".graph-panel", ".graph-under"].map(box),
  );
  // No room for a map beside the head: the point goes under it
  const beside = side.x - head.x - head.width >= 480;
  const left = beside ? head.x + head.width : stage.x;
  const top = beside ? stage.y : head.y + head.height;
  return [(left + side.x) / 2, (top + under.y) / 2];
}

test("F-27: the map fills the window, with the rest over it", async ({
  page,
}) => {
  await open(page);
  const size = page.viewportSize();
  const stage = await page.locator(".graph-stage").boundingBox();
  expect(stage.x).toBe(0);
  expect(stage.width).toBe(size.width);
  expect(Math.round(stage.y + stage.height)).toBe(size.height);
  // Nothing is selected: no panel over the map
  await expect(panel(page)).toBeHidden();
});

test("F-27: a point under the panel that opens for it moves out", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await pick(page, "Lightbox");
  const box = async (selector) => page.locator(selector).boundingBox();
  // Found: in the middle of the map above the panel, and on the screen
  let stage = await box(".graph-stage");
  let side = await box(".graph-panel");
  expect(side.height).toBeLessThan(stage.height * 0.6);
  expect(side.y + side.height).toBeLessThanOrEqual(stage.y + stage.height);
  const x = stage.width / 2;
  let y = (stage.y + side.y) / 2;
  await page.keyboard.press("Escape");
  // Drag it down to where the panel will be, and select it there
  await page.locator(".graph-stage").evaluate((s) => {
    s.scrollIntoView({ block: "end", behavior: "instant" });
  });
  const moved = await box(".graph-stage");
  y += moved.y - stage.y;
  const down = moved.y + moved.height - 60;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, down, { steps: 4 });
  await page.mouse.up();
  await page.mouse.click(x, down);
  const heading = panel(page).getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("Lightbox Test");
  // A click where it is now, above the panel, keeps it; the map is not
  // selected through the panel
  stage = await box(".graph-stage");
  side = await box(".graph-panel");
  await page.keyboard.press("Escape");
  await expect(heading).toHaveCount(0);
  await page.mouse.click(x, (stage.y + side.y) / 2);
  await expect(heading).toHaveText("Lightbox Test");
});

test("F-27: a click on a point selects it, a drag moves the map", async ({
  page,
}) => {
  // Without the animation the view is in place at once
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await pick(page, "Lightbox");
  const at = await middle(page);
  await page.keyboard.press("Escape");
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
  const topic = topicNamed(page, "Paging");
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
    await expect(surprise(page)).toBeFocused();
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
  const topic = page.locator(".graph-topic").nth(1);
  await expect(topic.locator("h3")).toHaveText("目次と見出し");
  await expect(topic.locator(".graph-period")).toHaveText("5本・2023〜2024年");
  await expect(topic.locator(".graph-subjects")).toContainText("目次");
});

// The data's posts are in the default language (English here)
test("F-27: another language's page uses the translations there are", async ({
  page,
}) => {
  await open(page, "/ja/page/graph/");
  const p = panel(page);
  const translated = page.locator('a[href="/ja/posts/p-01-sample-1/"]');
  await expect(translated).toHaveCount(1);
  const title = (await translated.textContent()).trim();
  await expect(translated).not.toHaveAttribute("lang");
  await pick(page, title);
  await expect(
    p.getByRole("link", { name: "読む", exact: true }),
  ).toHaveAttribute("href", "/ja/posts/p-01-sample-1/");

  // One that is not translated keeps its title and link, and says so
  const own = page.locator('.graph-posts a[href="/posts/p-03-with-toc/"]');
  await expect(own).toHaveAttribute("lang", "en");
  await expect(own).toHaveAttribute("hreflang", "en");
  await pick(page, "With TOC");
  await expect(p.getByText("Post With TOC", { exact: true })).toHaveAttribute(
    "lang",
    "en",
  );
  const link = p.getByRole("link", { name: "読む（English）" });
  await expect(link).toHaveAttribute("href", "/posts/p-03-with-toc/");
  await expect(link).toHaveAttribute("hreflang", "en");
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
    await expect(page.locator(".graph-stage")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".graph noscript p")).toBeVisible();
    await expect(page.locator(".graph-topic").first()).toBeVisible();
  });
});

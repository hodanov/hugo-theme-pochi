const { test, expect } = require("../e2e/fixtures");
const { settle } = require("../vrt/helpers");

// Line length of running Japanese text (JLREQ: about 35-40 characters). It is
// the paragraph's width over its font size, i.e. how many full-width
// characters fit on a line, measured on the first paragraph of the
// styleguide's text section.
const MEASURE = [
  { width: 360, min: 20 },
  { width: 375, min: 20 },
  { width: 1280, min: 36, max: 42 },
];

for (const { width, min, max } of MEASURE) {
  test(`Japanese body text fits ${min}${max ? `-${max}` : "+"} characters a line @${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/ja/page/styleguide/");
    await settle(page);
    const { inline, fontSize } = await page
      .locator(".heading-anchor-wrapper:has(#sg-text) ~ p")
      .first()
      .evaluate((p) => {
        const cs = getComputedStyle(p);
        const inline =
          p.clientWidth -
          parseFloat(cs.paddingLeft) -
          parseFloat(cs.paddingRight);
        return { inline, fontSize: parseFloat(cs.fontSize) };
      });
    const chars = inline / fontSize;
    const range = `${min}${max ? `-${max}` : "+"}`;
    const detail = `${chars.toFixed(1)} characters (${inline}px / ${fontSize}px), expected ${range}`;
    expect(chars, detail).toBeGreaterThanOrEqual(min);
    if (max) expect(chars, detail).toBeLessThanOrEqual(max);
  });
}

// Nothing scrolls the page sideways, down to the 320px of WCAG 1.4.10.
// Wide content (code, tables, long URLs) scrolls inside its own box.
const PAGES = [
  "/",
  "/posts/p-03-with-toc/",
  "/posts/p-04-no-toc/",
  "/archives/",
  "/search/?q=TOC",
  "/ja/page/styleguide/",
  "/page/graph/",
];
const WIDTHS = [320, 375, 768, 1024, 1280, 1440];

for (const path of PAGES) {
  for (const width of WIDTHS) {
    test(`no sideways page scroll: ${path} @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await settle(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `page is ${overflow}px wider than the window`).toBe(0);
    });
  }
}

// On mobile the article runs to the screen's edges, and its padding is the
// only margin beside the text
for (const path of ["/posts/p-03-with-toc/", "/page/about/"]) {
  test(`article fills the screen on mobile: ${path} @360`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(path);
    await settle(page);
    const { left, right, padding } = await page
      .locator("article")
      .evaluate((article) => {
        const box = article.getBoundingClientRect();
        const cs = getComputedStyle(article);
        return {
          left: box.left,
          right: document.documentElement.clientWidth - box.right,
          padding: [cs.paddingLeft, cs.paddingRight],
        };
      });
    expect(left).toBeCloseTo(0, 0);
    expect(right).toBeCloseTo(0, 0);
    expect(padding).toEqual(["16px", "16px"]);
  });
}

// The "#" of a heading link, shown on focus, sits in that padding
test("heading links stay on the screen on mobile @360", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/ja/page/styleguide/");
  await settle(page);
  const cut = await page.locator(".heading-anchor").evaluateAll((links) =>
    links
      .filter((a) => {
        const mark = a.querySelector("span").getBoundingClientRect();
        return Math.min(a.getBoundingClientRect().left, mark.left) < 0;
      })
      .map((a) => a.getAttribute("href")),
  );
  expect(cut).toEqual([]);
});

// On mobile, images in the text and tables use the article's padding too; a
// table still starts in line with the text, and a small image is centered
test("images and tables reach the screen's edges @375", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const edges = (locator) =>
    locator.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [box.left, document.documentElement.clientWidth - box.right];
    });

  await page.goto("/posts/p-03-with-toc/");
  await settle(page);
  expect(await edges(page.locator("article .featured-image-wrapper"))).toEqual([
    0, 0,
  ]);

  await page.goto("/posts/p-19-image-size/");
  await settle(page);
  const images = page.locator(".post-body > p > picture img");
  expect(await edges(images.nth(0))).toEqual([0, 0]);
  const [left, right] = await edges(images.nth(1));
  expect(left).toBeCloseTo(37.5, 0);
  expect(right).toBeCloseTo(37.5, 0);

  // An SVG is a plain <img>: wide, then narrower than the screen
  await page.goto("/posts/p-14-lightbox/");
  await settle(page);
  const diagram = page.locator(".post-body > p > img");
  await diagram.evaluate((img) => (img.style.width = "800px"));
  for (const gap of await edges(diagram)) expect(gap).toBeCloseTo(0, 0);
  await diagram.evaluate((img) => (img.style.width = "200px"));
  for (const gap of await edges(diagram)) expect(gap).toBeCloseTo(87.5, 0);

  await page.goto("/ja/page/styleguide/");
  await settle(page);
  const region = page.locator(".table-scroll").first();
  expect(await edges(region)).toEqual([0, 0]);
  const table = await region
    .locator("table")
    .evaluate((t) => t.getBoundingClientRect().left);
  expect(table).toBeCloseTo(16, 0);
});

// On mobile the content column fills the page, however short the page is
// (L-10: it used to shrink to its content and sit in the middle).
for (const path of [
  "/posts/p-03-with-toc/",
  "/posts/p-04-no-toc/",
  "/page/about/",
  "/404.html",
]) {
  test(`content column fills the page on mobile: ${path} @375`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto(path);
    await settle(page);
    const { contents, container } = await page.evaluate(() => {
      const contents = document.querySelector("#contents");
      const parent = contents.parentElement;
      const cs = getComputedStyle(parent);
      return {
        contents: contents.getBoundingClientRect().width,
        container:
          parent.clientWidth -
          parseFloat(cs.paddingLeft) -
          parseFloat(cs.paddingRight),
      };
    });
    expect(contents).toBeCloseTo(container, 0);
  });
}

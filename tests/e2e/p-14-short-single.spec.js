const { test, expect } = require("./fixtures");

// A short's own page. A short need not have a title, so wherever a name is
// needed (<title>, SNS card, JSON-LD, breadcrumb, share) it falls back to
// the start of the text, and to the date when there is no text.

const meta = (page, attr, key) =>
  page.locator(`head meta[${attr}="${key}"]`).getAttribute("content");

const jsonLd = async (page) => {
  const blocks = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  return blocks.map((text) => JSON.parse(text));
};

const byType = (nodes, type) => nodes.find((n) => n["@type"] === type);

const emptyKeys = (value, path = "$") => {
  if (value === null || value === "") return [path];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => emptyKeys(v, `${path}[${i}]`));
  }
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) =>
      emptyKeys(v, `${path}.${k}`),
    );
  }
  return [];
};

const UNTITLED = "/shorts/2026-01-01-0900/";
const DERIVED = /^Moved the example domain to a new/;

test.describe("P-14 Short page", () => {
  test("an untitled short is named by the start of its text", async ({
    page,
  }) => {
    await page.goto(UNTITLED);

    const title = await page.title();
    expect(title).toMatch(DERIVED);
    expect(title).toMatch(/ \| Pochi Example$/);
    // Cut short: not the whole paragraph
    expect(title).not.toContain("ten minutes");

    const ogTitle = await meta(page, "property", "og:title");
    expect(ogTitle).toMatch(DERIVED);
    expect(await meta(page, "name", "twitter:title")).toBe(ogTitle);

    // One h1, for screen readers only
    const h1 = page.locator("h1");
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveClass(/u-visually-hidden/);
    await expect(h1).toHaveText(DERIVED);

    await expect(page.locator(".short-body")).toContainText("ten minutes");
  });

  test("JSON-LD is a SocialMediaPosting with a breadcrumb", async ({
    page,
    baseURL,
  }) => {
    await page.goto(UNTITLED);
    const nodes = await jsonLd(page);
    for (const node of nodes) expect(emptyKeys(node)).toEqual([]);

    expect(byType(nodes, "BlogPosting")).toBeUndefined();
    const post = byType(nodes, "SocialMediaPosting");
    expect(post).toBeTruthy();
    expect(post.headline).toMatch(DERIVED);
    expect(post.articleBody).toContain("ten minutes");
    expect(post.datePublished).toBe("2026-01-01T09:00:00+09:00");
    expect(post.author.name).toBeTruthy();
    expect(post.url).toBe(`${baseURL}shorts/2026-01-01-0900/`);

    const items = byType(nodes, "BreadcrumbList").itemListElement;
    expect(items.at(-2).item).toBe(`${baseURL}shorts/`);
    expect(items.at(-1).name).toMatch(DERIVED);
  });

  test("a link leads back to the list; the share button names the short", async ({
    page,
    baseURL,
  }) => {
    await page.goto(UNTITLED);

    // Whether or not breadcrumbs are on (they are off on the example site)
    const back = page.locator(".short-back a");
    await expect(back).toHaveText("Back to Shorts");
    expect(new URL(await back.getAttribute("href"), baseURL).pathname).toBe(
      "/shorts/",
    );

    const share = page.locator("[data-share-button]");
    await expect(share).toHaveCount(1);
    await expect(share).toBeVisible();
    await expect(share).toHaveAttribute("data-share-title", DERIVED);
  });

  test("no post furniture: likes, contents, comments, related posts", async ({
    page,
  }) => {
    await page.goto(UNTITLED);
    await expect(page.locator("[data-like-root]")).toHaveCount(0);
    await expect(page.locator("[data-pochi-toc]")).toHaveCount(0);
    await expect(page.locator(".comment-wrapper")).toHaveCount(0);
    await expect(page.locator(".related-posts")).toHaveCount(0);
  });

  test("a titled short shows its title", async ({ page }) => {
    await page.goto("/shorts/2026-01-02-0800/");
    expect(await page.title()).toBe("A Titled Short | Pochi Example");
    const h1 = page.locator("h1");
    await expect(h1).toHaveText("A Titled Short");
    await expect(h1).toBeVisible();
  });

  test("a short with no text is named by its date", async ({ page }) => {
    await page.goto("/shorts/2026-01-04-2100/");
    expect(await page.title()).toBe(
      "Post from 2026-01-04 21:00 | Pochi Example",
    );
    await expect(page.locator(".short-body img")).toHaveCount(1);
  });

  test("a machine-translated short says so and links to the original", async ({
    page,
  }) => {
    // The Japanese version of UNTITLED is marked machineTranslated
    await page.goto("/ja/shorts/2026-01-01-0900/");
    const note = page.locator(".short-translated");
    await expect(note).toHaveCount(1);
    await expect(note).toContainText("英語から AI で翻訳しました。");
    const link = note.locator("a");
    await expect(link).toHaveText("原文を読む");
    await expect(link).toHaveAttribute("href", UNTITLED);
    await expect(link).toHaveAttribute("hreflang", "en");

    // The original says nothing
    await page.goto(UNTITLED);
    await expect(page.locator(".short-translated")).toHaveCount(0);
  });
});

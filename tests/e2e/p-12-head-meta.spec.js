const { test, expect } = require("./fixtures");

// P7A: SNS cards (og:image / twitter:card), JSON-LD, <title> and the RSS link.

const meta = (page, attr, key) =>
  page.locator(`head meta[${attr}="${key}"]`).getAttribute("content");

const jsonLd = async (page) => {
  const blocks = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  return blocks.map((text) => JSON.parse(text));
};

const byType = (nodes, type) => nodes.find((n) => n["@type"] === type);

// Google flags empty strings and nulls, so no key may be left without a value.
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

test.describe("P-12 Head meta", () => {
  test("post with a featured image gets a large card", async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto("/posts/p-03-with-toc/");

    const image = await meta(page, "property", "og:image");
    expect(image).toMatch(
      new RegExp(`^${baseURL}posts/p-03-with-toc/.+\\.(jpe?g|png)$`),
    );
    const width = Number(await meta(page, "property", "og:image:width"));
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(1200);
    expect(
      Number(await meta(page, "property", "og:image:height")),
    ).toBeGreaterThan(0);
    expect(await meta(page, "property", "og:image:alt")).toBe("Post With TOC");
    expect(await meta(page, "name", "twitter:card")).toBe(
      "summary_large_image",
    );
    expect(await meta(page, "name", "twitter:image")).toBe(image);

    const res = await request.get(image);
    expect(res.ok()).toBeTruthy();
    expect(res.headers()["content-type"]).toMatch(/^image\//);
  });

  test("post without a featured image keeps the small card", async ({
    page,
  }) => {
    await page.goto("/posts/p-01-sample-1/");
    await expect(page.locator('head meta[property="og:image"]')).toHaveCount(0);
    expect(await meta(page, "name", "twitter:card")).toBe("summary");
    // The tags Hugo's built-in template used to give stay in place
    expect(await meta(page, "property", "og:type")).toBe("article");
    expect(await meta(page, "property", "og:title")).toBe("Sample Post One");
    expect(await meta(page, "property", "og:description")).toBe(
      "First sample post for E2E home list.",
    );
  });

  test("title has no line breaks", async ({ request }) => {
    const post = await (await request.get("/posts/p-03-with-toc/")).text();
    expect(post).toContain("<title>Post With TOC | Pochi Example</title>");
    const home = await (await request.get("/")).text();
    expect(home).toContain("<title>Pochi Example</title>");
  });

  test("home links its RSS feed", async ({ page, baseURL }) => {
    await page.goto("/");
    const rss = page.locator(
      'head link[rel="alternate"][type="application/rss+xml"]',
    );
    await expect(rss).toHaveCount(1);
    expect(new URL(await rss.getAttribute("href"), baseURL).pathname).toBe(
      "/index.xml",
    );
  });

  test("post JSON-LD is a BlogPosting with a breadcrumb", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/posts/p-03-with-toc/");
    const nodes = await jsonLd(page);
    for (const node of nodes) expect(emptyKeys(node)).toEqual([]);

    const post = byType(nodes, "BlogPosting");
    expect(post).toBeTruthy();
    expect(post.image.url).toMatch(
      new RegExp(`^${baseURL}posts/p-03-with-toc/`),
    );
    expect(post.publisher["@type"]).toBe("Organization");
    expect(post.publisher.name).toBe("Pochi Example");
    expect(post.author.name).toBeTruthy();

    const crumbs = byType(nodes, "BreadcrumbList");
    expect(crumbs).toBeTruthy();
    const items = crumbs.itemListElement;
    expect(items.map((i) => i.position)).toEqual(items.map((_, i) => i + 1));
    expect(items.at(-1).item).toBe(`${baseURL}posts/p-03-with-toc/`);
    expect(items.at(-1).name).toBe("Post With TOC");
  });

  test("fixed page JSON-LD is a WebPage", async ({ page }) => {
    await page.goto("/page/about/");
    const nodes = await jsonLd(page);
    for (const node of nodes) expect(emptyKeys(node)).toEqual([]);
    expect(byType(nodes, "BlogPosting")).toBeUndefined();
    expect(byType(nodes, "WebPage")).toBeTruthy();
  });

  test("home JSON-LD has no SearchAction", async ({ page }) => {
    await page.goto("/");
    const nodes = await jsonLd(page);
    for (const node of nodes) expect(emptyKeys(node)).toEqual([]);
    const site = byType(nodes, "WebSite");
    expect(site).toBeTruthy();
    expect(site.potentialAction).toBeUndefined();
    expect(byType(nodes, "BreadcrumbList")).toBeUndefined();
  });
});

// Language alternates: a page lists itself and its translations, each one
// linking back, and x-default is the default language's version. A page in
// one language has none: hreflang names the same content in another
// language, so the other language's home is not one.
test.describe("P-12 Language alternates (hreflang)", () => {
  const alternates = (page, baseURL) =>
    page
      .locator('head link[rel="alternate"][hreflang]')
      .evaluateAll((links) =>
        links.map((l) => [l.getAttribute("hreflang"), l.getAttribute("href")]),
      )
      .then((pairs) =>
        pairs.map(([lang, href]) => [lang, new URL(href, baseURL).pathname]),
      );

  const translated = [
    ["en", "/posts/p-01-sample-1/"],
    ["ja", "/ja/posts/p-01-sample-1/"],
    ["x-default", "/posts/p-01-sample-1/"],
  ];

  test("a translated post and its translation list the same set", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/posts/p-01-sample-1/");
    expect(await alternates(page, baseURL)).toEqual(translated);
    await page.goto("/ja/posts/p-01-sample-1/");
    expect(await alternates(page, baseURL)).toEqual(translated);
  });

  test("the home pages list each other", async ({ page, baseURL }) => {
    const homes = [
      ["en", "/"],
      ["ja", "/ja/"],
      ["x-default", "/"],
    ];
    await page.goto("/");
    expect(await alternates(page, baseURL)).toEqual(homes);
    await page.goto("/ja/");
    expect(await alternates(page, baseURL)).toEqual(homes);
  });

  for (const path of ["/posts/p-03-with-toc/", "/shorts/2026-01-02-0800/"]) {
    test(`a page with no translation has none: ${path}`, async ({
      page,
      baseURL,
    }) => {
      await page.goto(path);
      expect(await alternates(page, baseURL)).toEqual([]);
    });
  }
});

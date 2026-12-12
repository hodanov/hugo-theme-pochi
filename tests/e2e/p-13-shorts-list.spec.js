const { test, expect } = require("./fixtures");

// Shorts: notes too small for a post, in a section of their own. The list
// shows each one in full (no click needed), newest first, with the time as
// the link to its own page. They stay out of the post lists and the main
// feed, and have a feed of their own.

const path = (href, baseURL) => new URL(href, baseURL).pathname;

test.describe("P-13 Shorts list", () => {
  // Top-level entries only: a thread's follow-ups sit inside its first
  // short (P-15)
  const ENTRIES = ".short-list > .short";
  const permalinks = (entries, baseURL) =>
    entries.evaluateAll(
      (els, base) =>
        els.map(
          (el) =>
            new URL(
              el
                .querySelector(":scope > .short-meta .short-permalink")
                .getAttribute("href"),
              base,
            ).pathname,
        ),
      baseURL,
    );

  test("lists shorts newest first, in full, with the time as the permalink", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/shorts/");

    await expect(page.locator(".main-content")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText("Shorts");
    await expect(page.locator(".shorts-description")).toHaveText(
      "Short notes, too small for a post.",
    );

    // The example site pages by 3
    const entries = page.locator(ENTRIES);
    await expect(entries).toHaveCount(3);
    expect(await permalinks(entries, baseURL)).toEqual([
      "/shorts/2026-01-06-0800/",
      "/shorts/2026-01-04-2100/",
      "/shorts/2026-01-03-1200/",
    ]);

    // The time as written (with its own offset), to the minute
    const time = entries
      .nth(1)
      .locator(":scope > .short-meta .short-permalink time");
    await expect(time).toHaveText("2026-01-04 21:00");
    await expect(time).toHaveAttribute("datetime", "2026-01-04T21:00:00+09:00");

    // The body is there in full, code block included
    await expect(
      entries.nth(2).locator(":scope > .short-body pre code"),
    ).toContainText("du -ah . | sort -rh");

    // Not cards: no link stretched over the entry
    await expect(entries.locator(".post-card-link")).toHaveCount(0);
  });

  test("every entry has a heading; a titled one shows it", async ({ page }) => {
    await page.goto("/shorts/");

    // Without a title the heading is for screen readers only, and is the
    // start of the text
    const code = page.locator(ENTRIES).nth(2).locator(":scope > h2");
    await expect(code).toHaveClass(/u-visually-hidden/);
    await expect(code).toHaveText(/^Handy one-liner for listing/);

    await page.goto("/shorts/page/2/");
    const titled = page.locator(ENTRIES).first().locator(":scope > h2");
    await expect(titled).toHaveText("A Titled Short");
    await expect(titled).toBeVisible();
    await expect(titled).not.toHaveClass(/u-visually-hidden/);
  });

  test("older shorts are on page 2, with links in the body intact", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/shorts/");
    const next = page.locator('nav[aria-label="Pagination"] a', {
      hasText: "2",
    });
    await expect(next.first()).toBeVisible();

    await page.goto("/shorts/page/2/");
    const entries = page.locator(ENTRIES);
    await expect(entries).toHaveCount(3);
    expect(await permalinks(entries, baseURL)).toEqual([
      "/shorts/2026-01-02-0800/",
      "/shorts/2026-01-01-1830/",
      "/shorts/2026-01-01-0900/",
    ]);
    await expect(entries.locator("time")).toHaveText([
      "2026-01-02 08:00",
      "2026-01-01 18:30",
      "2026-01-01 09:00",
    ]);

    const inBody = entries.nth(2).locator(".short-body a");
    // (the typographer curls the apostrophe)
    await expect(inBody).toHaveText(/^the registrar.s guide$/);
    expect(await inBody.getAttribute("href")).toBe("https://example.com/guide");
  });

  test("the list links its own feed", async ({ page, baseURL }) => {
    await page.goto("/shorts/");
    const rss = page.locator(
      'head link[rel="alternate"][type="application/rss+xml"]',
    );
    await expect(rss).toHaveCount(1);
    expect(path(await rss.getAttribute("href"), baseURL)).toBe(
      "/shorts/index.xml",
    );
    // Named like the page (its <title>), not just the site
    expect(await rss.getAttribute("title")).toBe("Shorts | Pochi Example");
  });

  test("the home page's feed link keeps the site's name", async ({ page }) => {
    await page.goto("/");
    const rss = page.locator(
      'head link[rel="alternate"][type="application/rss+xml"]',
    );
    expect(await rss.getAttribute("title")).toBe("Pochi Example");
  });
});

test.describe("P-13 Shorts feeds", () => {
  const items = (xml) => xml.split("<item>").slice(1);
  // The channel's own title and description (before the first item)
  const channel = (xml) => {
    const head = xml.split("<item>")[0];
    return {
      title: head.match(/<title>([^<]*)<\/title>/)[1],
      description: head.match(/<description>([^<]*)<\/description>/)[1],
    };
  };

  // Named like the pages (their <title> and meta description), in the
  // site's language: no "Recent content in ... on ..."
  test("each feed is named and described like its page", async ({
    request,
  }) => {
    const shorts = await (await request.get("/shorts/index.xml")).text();
    expect(channel(shorts)).toEqual({
      title: "Shorts | Pochi Example",
      description: "Short notes, too small for a post.",
    });

    const main = await (await request.get("/index.xml")).text();
    expect(channel(main)).toEqual({
      title: "Pochi Example",
      description: "Pochi example site for theme E2E tests.",
    });
  });

  test("the main feed leaves shorts out", async ({ request }) => {
    const xml = await (await request.get("/index.xml")).text();
    expect(items(xml).length).toBeGreaterThan(0);
    expect(xml).toContain("/posts/");
    expect(xml).not.toContain("/shorts/");
  });

  test("the shorts feed has every short, titled and in full", async ({
    request,
  }) => {
    const res = await request.get("/shorts/index.xml");
    expect(res.ok()).toBeTruthy();
    const xml = await res.text();

    const shorts = items(xml);
    // Every short, follow-ups in a thread included
    expect(shorts).toHaveLength(8);
    for (const item of shorts) {
      expect(item).toMatch(/<title>[^<\s][^<]*<\/title>/);
      expect(item).toContain("/shorts/");
    }
    // The whole body (code block included), not a summary
    expect(xml).toContain("Handy one-liner for listing the largest files");
    expect(xml).toMatch(/&lt;pre[^]*?sort/);
    expect(xml).toContain("<title>A Titled Short</title>");
  });
});

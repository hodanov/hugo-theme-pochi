const { test, expect } = require("./fixtures");

test.describe("F-04/05 Search", () => {
  test("search returns matching results", async ({ page }) => {
    const query = "TOC";
    await page.goto("/");

    await expect(page.locator(".main-content")).toBeVisible();
    await page.fill("#search-query", query);
    await page.click("#searchsubmit");
    // PJAX uses pushState so wait for URL change via location check
    await page.waitForFunction(
      (q) =>
        location.pathname === "/search/" &&
        new URLSearchParams(location.search).get("q") === q,
      query,
    );

    const results = page.locator("#search-results");
    await expect(results).toHaveCount(1);
    await expect(results).toContainText("Post With TOC");

    const rows = results.locator(".post-row");
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
  });

  test("search shows empty state when no results", async ({ page }) => {
    const query = "no-results-keyword-xyz";
    await page.goto("/");

    await expect(page.locator(".main-content")).toBeVisible();
    await page.fill("#search-query", query);
    await page.click("#searchsubmit");
    // PJAX uses pushState so wait for URL change via location check
    await page.waitForFunction(
      (q) =>
        location.pathname === "/search/" &&
        new URLSearchParams(location.search).get("q") === q,
      query,
    );

    const empty = page.locator(".search-results-empty");
    await expect(empty).toHaveCount(1);
    await expect(empty).toContainText(
      /一致する結果はありません|No matches found/,
    );
  });

  // A short in the results is marked with its section's name, and shows
  // when it was written only, as on the shorts list. A post is as before.
  test("a short in the results is marked as one", async ({ page }) => {
    // "heading" is in a post and in a short ("A Titled Short")
    await page.goto("/search/?q=heading");
    const rows = page.locator("#search-results .post-row");
    const toShort = page.locator('.post-card-link[href*="/shorts/"]');
    const short = rows.filter({ has: toShort }).first();
    const post = rows.filter({ hasNot: toShort }).first();

    await expect(short).toContainText("A Titled Short");
    await expect(short.locator(".search-result-section")).toHaveText("Shorts");
    await expect(short.locator("time")).toHaveCount(1);

    await expect(post).toBeVisible();
    await expect(post.locator(".search-result-section")).toHaveCount(0);
    await expect(post.locator("time")).toHaveCount(2);
  });

  // A short with no title is named by the start of its text. As on the
  // shorts list, that name is its heading for screen readers only, so the
  // text is shown once, in the excerpt, and the card is still the link.
  test("an untitled short shows its text once", async ({ page }) => {
    await page.goto("/search/?q=registrar");
    const row = resultTo(page, "/shorts/2026-01-01-0900/");
    const start = "Moved the example domain";

    await expect(
      row.getByRole("heading", { level: 2, name: new RegExp(`^${start}`) }),
    ).toHaveCount(1);
    await expect(
      row.getByRole("link", { name: new RegExp(`^${start}`) }),
    ).toHaveCount(1);
    expect((await visibleText(row)).split(start)).toHaveLength(2);
    await expect(row.locator(".post-excerpt")).toContainText(start);
    await expect(row.locator(".post-excerpt mark").first()).toHaveText(
      "registrar",
    );
    await expect(row.locator(".search-result-section")).toHaveText("Shorts");
    await expect(row.locator("time")).toHaveCount(1);

    // The text opens the short: the title link's cover is over it
    const excerpt = await row.locator(".post-excerpt").boundingBox();
    await page.mouse.click(
      excerpt.x + excerpt.width / 2,
      excerpt.y + excerpt.height / 2,
    );
    await expect(page).toHaveURL(/\/shorts\/2026-01-01-0900\/$/);
  });

  // The excerpt reads as written: ’ is shown, not "&rsquo;", and a tag in
  // the text (raw `<img>`) stays text.
  test("an excerpt shows its characters, not entities", async ({ page }) => {
    await page.goto("/search/?q=registrar");
    const quote = resultTo(page, "/shorts/2026-01-01-0900/").locator(
      ".post-excerpt",
    );
    await expect(quote).toContainText("the registrar’s guide");
    await expect(quote).not.toContainText("&");
    await expect(quote.locator("mark")).toHaveText(["registrar", "registrar"]);

    await page.goto("/search/?q=hints");
    const tag = resultTo(page, "/posts/p-19-image-size/").locator(
      ".post-excerpt",
    );
    await expect(tag).toContainText("and raw <img> HTML.");
    await expect(tag.locator("img")).toHaveCount(0);
    await expect(tag.locator("mark")).toHaveText(["hints"]);
  });

  // A title of its own (a post, a titled short) is shown as before. So is
  // the name of a short with no text to show (an image only), as nothing
  // else in the card would say what it is.
  test("a title is shown above the date", async ({ page }) => {
    await page.goto("/search/?q=heading");
    for (const title of ["A Titled Short", "Post Without TOC"]) {
      const row = page
        .locator("#search-results .post-row")
        .filter({ has: page.getByRole("heading", { level: 2, name: title }) });
      expect(await visibleText(row)).toMatch(new RegExp(`^${title} `));
    }

    await page.goto("/search/?q=Post%20from");
    const imageOnly = resultTo(page, "/shorts/2026-01-04-2100/");
    expect(await visibleText(imageOnly)).toMatch(
      /^Post from 2026-01-04 21:00 /,
    );
  });
});

// The search result whose card links to `path`
function resultTo(page, path) {
  return page
    .locator("#search-results .post-row")
    .filter({ has: page.locator(`.post-card-link[href$="${path}"]`) });
}

// The text a reader sees in an element, white space collapsed: text that is
// neither hidden nor clipped out of sight (u-visually-hidden, for screen
// readers only).
function visibleText(locator) {
  return locator.evaluate((root) => {
    const seen = (el) => {
      for (let e = el; e && root.contains(e); e = e.parentElement) {
        const style = getComputedStyle(e);
        if (style.display === "none" || style.visibility === "hidden") {
          return false;
        }
        const box = e.getBoundingClientRect();
        const clipped = style.overflow === "hidden" || style.clip !== "auto";
        if (clipped && (box.width <= 1 || box.height <= 1)) return false;
      }
      return true;
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let text = "";
    while (walker.nextNode()) {
      if (seen(walker.currentNode.parentElement)) {
        text += walker.currentNode.data;
      }
    }
    return text.replace(/\s+/g, " ").trim();
  });
}

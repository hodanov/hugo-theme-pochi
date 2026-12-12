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
});

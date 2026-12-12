const { test, expect } = require("./fixtures");

test.describe("F-06 Pagination", () => {
  // The posts list is paged (the home page shows the latest few only)
  test("navigates to next page", async ({ page }) => {
    await page.goto("/posts/");

    await expect(page.locator(".main-content")).toBeVisible();

    const firstTitle = await page.locator(".post-title h2").first().innerText();
    const nextLink = page
      .locator('.pagination-index a[aria-label="Next page"]')
      .first();

    await expect(nextLink).toBeVisible();
    await Promise.all([page.waitForURL(/page\/2/), nextLink.click()]);

    const secondTitle = await page
      .locator(".post-title h2")
      .first()
      .innerText();
    expect(secondTitle).not.toEqual(firstTitle);
  });
});

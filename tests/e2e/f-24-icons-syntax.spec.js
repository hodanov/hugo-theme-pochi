const { test, expect } = require("./fixtures");

// P7C: icons come from one cached sprite file, and code highlighting takes
// its colors from the theme tokens instead of Chroma's inline styles.

test.describe("F-24 Icons and syntax colors", () => {
  test("icons reference the external sprite", async ({ page, request }) => {
    // The menu button is shown on mobile only
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/");
    await expect(page.locator("body symbol")).toHaveCount(0);

    const href = await page
      .locator("#menu-bar-btn svg.icon use")
      .getAttribute("href");
    expect(href).toMatch(/^\/icons\/sprite\.min\.[0-9a-f]+\.svg#icon-menu$/);

    const res = await request.get(href.split("#")[0]);
    expect(res.ok()).toBeTruthy();
    const body = await res.text();
    for (const id of ["icon-menu", "icon-search", "icon-heart"]) {
      expect(body).toContain(`id="${id}"`);
    }

    // The icon is drawn once the sprite arrives
    await expect
      .poll(() =>
        page
          .locator("#menu-bar-btn svg.icon use")
          .evaluate((el) => el.getBBox().width),
      )
      .toBeGreaterThan(0);
  });

  test("code blocks use classes, colored by the syntax tokens", async ({
    page,
  }) => {
    await page.goto("/posts/p-15-code-copy/");
    const pre = page.locator("pre.chroma").first();
    await expect(pre).toBeVisible();
    expect(await pre.getAttribute("style")).toBeNull();
    await expect(pre.locator("span[style]")).toHaveCount(0);

    const keyword = pre.locator(".k, .kd").first();
    const [actual, expected] = await keyword.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--pochi-syntax-keyword)";
      el.parentElement.appendChild(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(el).color, want];
    });
    expect(expected).not.toBe("");
    expect(actual).toBe(expected);
  });
});

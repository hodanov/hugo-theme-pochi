const { test, expect } = require("./fixtures");

// The "footer" menu: in the footer, and in the side nav under the main menu
test.describe("F-28 Footer menu", () => {
  const FOOTER = "footer .footer-nav";

  test("lists the menu's entries and leads to them", async ({ page }) => {
    await page.goto("/");

    const nav = page.locator(FOOTER);
    await expect(nav).toHaveAccessibleName("Footer navigation");
    await expect(nav.locator("a")).toHaveText(["About", "Archives"]);

    await nav.locator('a[href="/page/about/"]').click();
    await page.waitForURL("**/page/about/");
    await expect(page.locator("h1")).toContainText("About");
  });

  test("marks the current page, also after a PJAX navigation", async ({
    page,
  }) => {
    await page.goto("/");
    const about = page.locator(`${FOOTER} a[href="/page/about/"]`);
    const archives = page.locator(`${FOOTER} a[href="/archives/"]`);
    await expect(page.locator(`${FOOTER} a[aria-current]`)).toHaveCount(0);

    // Gone if the browser loads the page anew
    await page.evaluate(() => (window.__sameDocument = true));
    await about.click();
    await page.waitForURL("**/page/about/");
    await expect(about).toHaveAttribute("aria-current", "page");
    // Not by color alone
    await expect(about).toHaveCSS("text-decoration-line", "underline");
    await expect(archives).not.toHaveAttribute("aria-current");
    expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  });

  test("follows the language after a PJAX switch", async ({ page }) => {
    await page.goto("/posts/p-01-sample-1/");
    await page.locator("#lang-switcher-container a").click();
    await expect(page).toHaveURL(/\/ja\/posts\/p-01-sample-1\//);

    const nav = page.locator(FOOTER);
    await expect(nav).toHaveAccessibleName("フッターナビゲーション");
    await expect(nav.locator("a").first()).toHaveAttribute(
      "href",
      "/ja/page/about/",
    );
  });

  test("scroll to top still works after the footer is replaced", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await page.locator('#menu-global-nav a[href="/posts/"]').click();
    await page.waitForURL("**/posts/");

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator("#scroll-to-top a").click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("keeps to one line on a wide screen and fits a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    const nav = page.locator(FOOTER);
    const credits = page.locator("footer .footer-credits");
    const wide = [await nav.boundingBox(), await credits.boundingBox()];
    expect(wide[1].x).toBeGreaterThan(wide[0].x + wide[0].width);
    // --pochi-footer-min-height (4rem), which the page heights count on
    const footer = await page.locator("footer.footer-section").boundingBox();
    expect(footer.height).toBeLessThanOrEqual(64);

    await page.setViewportSize({ width: 375, height: 812 });
    const narrow = [await nav.boundingBox(), await credits.boundingBox()];
    expect(narrow[1].y).toBeGreaterThanOrEqual(narrow[0].y + narrow[0].height);
  });

  test("is in the side nav, under the main menu", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    await page.locator("#menu-bar-btn").click();

    const links = page.locator("#side-nav .side-nav-footer-menu a");
    await expect(links).toHaveText(["About", "Archives"]);
    const main = await page.locator("#menu-global-nav-for-phone").boundingBox();
    const first = await links.first().boundingBox();
    expect(first.y).toBeGreaterThanOrEqual(main.y + main.height);

    await links.first().click();
    await page.waitForURL("**/page/about/");
    await expect(page.locator("#side-nav")).toBeHidden();
    await expect(links.first()).toHaveAttribute("aria-current", "page");
  });
});

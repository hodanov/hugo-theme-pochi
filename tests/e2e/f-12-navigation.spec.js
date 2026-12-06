const { test, expect } = require("./fixtures");

// P8: the browser navigates (no PJAX). Speculation rules load the next page
// ahead, the back button restores the page where it was left, and a page
// that is prerendered or comes back from the back/forward cache stays right.

const POST = "/posts/p-03-with-toc/";

test.describe("F-12 Page navigation", () => {
  test("an internal link loads a new document", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      window.__pochiSameDocument = true;
    });
    const link = page.locator(".post-card-link").first();
    const path = new URL(await link.getAttribute("href"), page.url()).pathname;
    await Promise.all([page.waitForURL(`**${path}`), link.click()]);
    await expect(page.locator("main h1")).toBeVisible();
    expect(await page.evaluate(() => window.__pochiSameDocument)).toBe(
      undefined,
    );
  });

  test("nothing of PJAX is left on the page", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#pjax-announcer")).toHaveCount(0);
    expect(await page.evaluate(() => typeof window.__pochiNavigate)).toBe(
      "undefined",
    );
  });

  test("speculation rules prerender same-site links, but not search or queries", async ({
    page,
  }) => {
    await page.goto("/");
    const scripts = page.locator('script[type="speculationrules"]');
    await expect(scripts).toHaveCount(1);
    const rules = JSON.parse(await scripts.textContent());
    expect(Object.keys(rules)).toEqual(["prerender"]);
    const [rule] = rules.prerender;
    expect(rule.source).toBe("document");
    expect(rule.eagerness).toBe("moderate");
    const conditions = JSON.stringify(rule.where);
    expect(conditions).toContain('"href_matches":"/*"');
    expect(conditions).toContain('"href_matches":"/search/*"');
    expect(conditions).toContain("[href*='?']");
    expect(conditions).toContain("[rel~=nofollow]");
  });

  test("going back restores the scroll position", async ({ page }) => {
    // Narrow, so the list of cards is long enough to scroll
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto("/");
    const target = await page.evaluate(() => {
      const y = Math.min(
        600,
        document.documentElement.scrollHeight - innerHeight - 50,
      );
      window.scrollTo(0, y);
      return y;
    });
    expect(target).toBeGreaterThan(200);
    await page.waitForFunction((y) => Math.round(scrollY) === y, target);
    const link = page.locator(".post-card-link").last();
    const path = new URL(await link.getAttribute("href"), page.url()).pathname;
    // Follow the link without scrolling it into view first
    await Promise.all([
      page.waitForURL(`**${path}`),
      link.evaluate((a) => a.click()),
    ]);
    await expect(page.locator("main h1")).toBeVisible();

    await page.goBack({ waitUntil: "commit" });
    await page.waitForURL((url) => url.pathname === "/");
    await expect
      .poll(() => page.evaluate(() => Math.round(scrollY)))
      .toBeGreaterThan(target - 50);
    expect(await page.evaluate(() => Math.round(scrollY))).toBeLessThan(
      target + 50,
    );
  });

  test("a prerendered page fetches the like count only once it is shown", async ({
    page,
  }) => {
    let likeRequests = 0;
    page.on("request", (req) => {
      if (req.url().includes("/like?slug=") && req.method() === "GET") {
        likeRequests += 1;
      }
    });
    // Load the post as if it were being prerendered
    await page.addInitScript(() => {
      let prerendering = true;
      Object.defineProperty(document, "prerendering", {
        configurable: true,
        get: () => prerendering,
      });
      window.__pochiActivate = () => {
        prerendering = false;
        document.dispatchEvent(new Event("prerenderingchange"));
      };
    });
    await page.goto(POST);
    await page.waitForTimeout(300);
    expect(likeRequests).toBe(0);

    await page.evaluate(() => window.__pochiActivate());
    await expect.poll(() => likeRequests).toBe(1);
  });

  test("a page back from the back/forward cache takes the stored theme", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/light/);

    // Another page chose dark while this one sat in the cache
    await page.evaluate(() => {
      localStorage.setItem("pref-theme", "dark");
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    });
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme-pref",
      "dark",
    );
  });
});

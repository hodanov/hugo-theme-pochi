const { test, expect } = require("./fixtures");
const {
  TAGS_URL,
  watchGoogle,
  asOrdinaryBrowser,
  swapToNextPost,
  settle,
} = require("./google-tags");

// Visits left out of Google Analytics and AdSense: automated browsers, and
// devices that opened a page with ?analytics=off. Runs against the server
// with made-up IDs (playwright.config.js).
const POST = "/posts/p-01-sample-1/";
const CLAUDE_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Claude-Agent/1.0";

test.use({ baseURL: TAGS_URL });

const excluded = (page) =>
  page.evaluate(() => window.__pochiVisit && window.__pochiVisit.excluded);

test.describe("F-29 Visits left out of analytics and ads", () => {
  test("an ordinary visit is counted and asks for ads, also after a swap", async ({
    page,
  }) => {
    await asOrdinaryBrowser(page);
    const seen = await watchGoogle(page);
    await page.goto(POST);
    await expect.poll(() => seen.ads).toBe(1);
    expect(seen.views).toHaveLength(1);
    expect(await excluded(page)).toBe(false);
    await expect(page.locator(".ads-wrapper")).toBeVisible();
    await expect(page.locator("[data-pochi-visit-notice]")).toBeHidden();

    await swapToNextPost(page);
    await expect.poll(() => seen.ads).toBe(2);
    expect(seen.views).toHaveLength(2);
  });

  const automated = [
    { name: "navigator.webdriver", setUp: async () => {} },
    {
      name: "a user agent with Claude in it",
      userAgent: CLAUDE_UA,
      setUp: asOrdinaryBrowser,
    },
  ];
  for (const { name, userAgent, setUp } of automated) {
    test.describe(name, () => {
      if (userAgent) test.use({ userAgent });

      test("leaves the visit out, also after a swap", async ({ page }) => {
        await setUp(page);
        const seen = await watchGoogle(page);
        await page.goto(POST);
        expect(await excluded(page)).toBe(true);
        await swapToNextPost(page);
        await settle(page);
        expect(seen).toEqual({ views: [], ads: 0 });

        // The empty slot takes no space, but keeps a width for AdSense
        const slot = await page.locator(".ads-wrapper").evaluate((el) => ({
          height: el.getBoundingClientRect().height,
          unit: el.querySelector("ins").getBoundingClientRect().width,
        }));
        expect(slot.height).toBe(0);
        expect(slot.unit).toBeGreaterThan(0);
      });
    });
  }

  test("?analytics=off leaves the device out until ?analytics=on", async ({
    page,
  }) => {
    await asOrdinaryBrowser(page);
    const seen = await watchGoogle(page);
    const notice = page.locator("[data-pochi-visit-notice]");

    await page.goto(`${POST}?a=1&analytics=off#x`);
    await expect(notice).toBeVisible();
    await expect(notice.getByRole("status")).toContainText("no longer counted");
    // Only the parameter goes, so the URL can be shared
    expect(page.url()).toBe(new URL(`${POST}?a=1#x`, TAGS_URL).href);
    await notice.getByRole("button", { name: "Close" }).click();
    await expect(notice).toBeHidden();

    // Another page, and a swap from it
    await page.goto("/posts/p-01-sample-2/");
    expect(await excluded(page)).toBe(true);
    await expect(notice).toBeHidden();
    await swapToNextPost(page);
    await settle(page);
    expect(seen).toEqual({ views: [], ads: 0 });

    await page.goto(`${POST}?analytics=on`);
    await expect(notice.getByRole("status")).toContainText("counted");
    expect(await excluded(page)).toBe(false);
    await expect.poll(() => seen.ads).toBe(1);
    // The parameter is gone before Analytics reads the URL
    expect(seen.views).toEqual([new URL(POST, TAGS_URL).href]);
  });

  test("a link to ?analytics=off loads the page in full", async ({ page }) => {
    await asOrdinaryBrowser(page);
    await watchGoogle(page);
    await page.goto(POST);
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "/?analytics=off";
      link.textContent = "Leave this device out";
      document.querySelector(".post-body").prepend(link);
    });
    await page.getByRole("link", { name: "Leave this device out" }).click();
    await expect(page.locator("[data-pochi-visit-notice]")).toBeVisible();
    expect(await excluded(page)).toBe(true);
  });

  test("?analytics=on says so when the browser is an automated one", async ({
    page,
  }) => {
    await watchGoogle(page);
    await page.goto(`${POST}?analytics=on`);
    await expect(
      page.locator("[data-pochi-visit-notice]").getByRole("status"),
    ).toContainText("automated");
  });

  test("?analytics=off still counts for the page when storage is blocked", async ({
    page,
  }) => {
    await asOrdinaryBrowser(page);
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get: () => {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    });
    const seen = await watchGoogle(page);
    // The like button and the theme toggle may complain without storage; only
    // the exclusion matters here
    await page.goto(`${POST}?analytics=off`);
    await expect(
      page.locator("[data-pochi-visit-notice]").getByRole("status"),
    ).toContainText("did not let the setting be saved");
    await settle(page);
    expect(seen).toEqual({ views: [], ads: 0 });
  });

  test("a site with neither tag carries none of this", async ({ page }) => {
    const plain =
      process.env.E2E_BASE_URL ||
      `http://127.0.0.1:${process.env.E2E_PORT || "10391"}/`;
    await page.goto(new URL(POST, plain).href);
    expect(await page.evaluate(() => "__pochiVisit" in window)).toBe(false);
    await expect(page.locator("[data-pochi-visit-notice]")).toHaveCount(0);
  });
});

const { test, expect } = require("./fixtures");
const {
  TAGS_URL,
  watchGoogle,
  asOrdinaryBrowser,
  swapToNextPost,
  settle,
} = require("./google-tags");

// The scripts in the ad code do not run when PJAX swaps a post in, so
// navigation.js loads the library and asks for the ad. One request a unit:
// one too many is an error, in the stub as in Google's library.
const POST = "/posts/p-01-sample-1/";

test.use({ baseURL: TAGS_URL });

// Follow the first post's link on a list, without a full load
async function swapToFirstPost(page) {
  await page.evaluate(() => (window.__sameDocument = true));
  await page.locator(".post-row a").first().click();
  await page.waitForURL(/\/posts\/p-/);
  await expect(page.locator("ins.adsbygoogle")).toHaveCount(1);
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
}

// The unit on the page has its ad
const filled = (page) =>
  expect(
    page.locator("ins.adsbygoogle[data-adsbygoogle-status='done']"),
  ).toHaveCount(1);

test.describe("F-30 Ads after a PJAX swap", () => {
  for (const [name, path] of [
    ["the home page", "/"],
    ["a list", "/posts/"],
  ]) {
    test(`from ${name} to a post, the ad is asked for once`, async ({
      page,
    }) => {
      await asOrdinaryBrowser(page);
      const seen = await watchGoogle(page);
      await page.goto(path);
      expect(seen.ads).toBe(0);

      await swapToFirstPost(page);
      await filled(page);
      await settle(page);
      expect(seen.ads).toBe(1);
    });
  }

  test("from post to post, and back and forward, each page asks once", async ({
    page,
  }) => {
    await asOrdinaryBrowser(page);
    const seen = await watchGoogle(page);
    await page.goto("/posts/");
    await swapToFirstPost(page);
    await filled(page);

    const first = page.url();
    await page.locator(".post-nav a").first().click();
    await page.waitForURL((url) => url.href !== first);
    await expect.poll(() => seen.ads).toBe(2);

    await page.goBack();
    await expect(page).toHaveURL(first);
    await expect.poll(() => seen.ads).toBe(3);

    // The list has no unit, and the way forward again asks anew
    await page.goBack();
    await expect(page.locator("ins.adsbygoogle")).toHaveCount(0);
    await page.goForward();
    await expect.poll(() => seen.ads).toBe(4);
    await filled(page);
    await settle(page);
    expect(seen.ads).toBe(4);
  });

  for (const [name, path, swap] of [
    ["a list", "/posts/", swapToFirstPost],
    ["a post", POST, swapToNextPost],
  ]) {
    test(`from ${name}, moving on before the library arrives asks once`, async ({
      page,
    }) => {
      await asOrdinaryBrowser(page);
      let arrive;
      const holdLibrary = new Promise((resolve) => (arrive = resolve));
      const seen = await watchGoogle(page, { holdLibrary });
      // The held library keeps the load event back
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await swap(page);
      const url = page.url();
      await page.locator(".post-nav a").first().click();
      await page.waitForURL((next) => next.href !== url, {
        waitUntil: "commit",
      });
      await expect(page.locator("ins.adsbygoogle")).toHaveCount(1);

      arrive();
      await filled(page);
      await settle(page);
      expect(seen.ads).toBe(1);
    });
  }

  test("the card goes away when AdSense has no ad for it", async ({ page }) => {
    await asOrdinaryBrowser(page);
    await watchGoogle(page);
    await page.goto("/posts/");
    await swapToFirstPost(page);
    await filled(page);
    await expect(page.locator(".ads-wrapper")).toBeVisible();
    await page
      .locator("ins.adsbygoogle")
      .evaluate((el) => el.setAttribute("data-ad-status", "unfilled"));
    await expect(page.locator(".ads-wrapper")).toBeHidden();
  });

  test("a device left out asks for none and loads no library", async ({
    page,
  }) => {
    await asOrdinaryBrowser(page);
    const seen = await watchGoogle(page);
    const libraries = [];
    page.on("request", (request) => {
      if (request.url().includes("adsbygoogle.js")) libraries.push(request);
    });
    await page.goto("/posts/?analytics=off");
    await swapToFirstPost(page);
    await settle(page);
    expect(seen.ads).toBe(0);
    expect(libraries).toHaveLength(0);
  });
});

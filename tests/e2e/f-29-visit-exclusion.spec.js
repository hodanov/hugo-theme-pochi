const { test, expect } = require("./fixtures");

// Visits left out of Google Analytics and AdSense: automated browsers, and
// devices that opened a page with ?analytics=off. Runs against the server
// with made-up IDs (playwright.config.js).
const TAGS_URL = `http://127.0.0.1:${process.env.E2E_TAGS_PORT || "10392"}/`;
const POST = "/posts/p-01-sample-1/";
const CLAUDE_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Claude-Agent/1.0";

// Stand-ins for Google's two scripts, which follow the switches as Google
// documents them: gtag.js sends nothing when ga-disable-<ID> is set before
// the first gtag() call, and adsbygoogle.js asks for no ad while
// pauseAdRequests is 1. They also send a view for a history change, as GA4's
// enhanced measurement does.
const GTAG = `(() => {
  const id = new URL(document.currentScript.src).searchParams.get("id");
  const send = () => {
    if (window["ga-disable-" + id] === true) return;
    fetch("https://www.google-analytics.com/g/collect?dl=" + encodeURIComponent(location.href), { method: "POST", mode: "no-cors" });
  };
  send();
  const push = history.pushState;
  history.pushState = function (...args) { push.apply(this, args); send(); };
})();`;
const ADS = `(() => {
  if (window.adsbygoogle && window.adsbygoogle.loaded) return;
  const queue = window.adsbygoogle || [];
  const ask = () => {
    if (window.adsbygoogle.pauseAdRequests) return;
    const unit = document.querySelector("ins.adsbygoogle:not([data-adsbygoogle-status])");
    if (!unit) return;
    unit.setAttribute("data-adsbygoogle-status", "done");
    fetch("https://googleads.g.doubleclick.net/pagead/ads", { mode: "no-cors" });
  };
  window.adsbygoogle = { loaded: true, pauseAdRequests: queue.pauseAdRequests, push: ask };
  Array.from(queue).forEach(ask);
})();`;

test.use({ baseURL: TAGS_URL });

// What reached Google: views counted (their page URLs) and ads asked for
async function watchGoogle(page) {
  const seen = { views: [], ads: 0 };
  const script = (body) => (route) =>
    route.fulfill({ contentType: "text/javascript", body });
  await page.route("https://www.googletagmanager.com/**", script(GTAG));
  await page.route("https://pagead2.googlesyndication.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: ADS,
    }),
  );
  await page.route("https://www.google-analytics.com/**", (route) => {
    seen.views.push(new URL(route.request().url()).searchParams.get("dl"));
    return route.fulfill({ status: 204 });
  });
  await page.route("https://googleads.g.doubleclick.net/**", (route) => {
    seen.ads += 1;
    return route.fulfill({ status: 204 });
  });
  return seen;
}

const asOrdinaryBrowser = (page) =>
  page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
    }),
  );

const excluded = (page) =>
  page.evaluate(() => window.__pochiVisit && window.__pochiVisit.excluded);

// Follow a link in the post to another post without a full load
async function swapToNextPost(page) {
  const link = page.locator(".post-nav a").last();
  await page.evaluate(() => (window.__sameDocument = true));
  const path = new URL(await link.getAttribute("href"), page.url()).pathname;
  await link.click();
  await page.waitForURL((url) => url.pathname === path);
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
}

// Long enough for the delayed ad requests of navigation.js (1200ms)
const settle = (page) => page.waitForTimeout(1500);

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

const { expect } = require("./fixtures");

// Helpers for the server with Google's tags set up (playwright.config.js)
const TAGS_URL = `http://127.0.0.1:${process.env.E2E_TAGS_PORT || "10392"}/`;

// Stand-ins for Google's two scripts, which follow the switches as Google
// documents them: gtag.js sends nothing when ga-disable-<ID> is set before
// the first gtag() call, and adsbygoogle.js asks for no ad while
// pauseAdRequests is 1. gtag.js also sends a view for a history change, as
// GA4's enhanced measurement does. Each request in adsbygoogle fills one
// unit, and one too many is an error (which fails the test), as in Google's.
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
    if (!unit) throw new Error("adsbygoogle.push(): every unit already has an ad");
    unit.setAttribute("data-adsbygoogle-status", "done");
    fetch("https://googleads.g.doubleclick.net/pagead/ads", { mode: "no-cors" });
  };
  window.adsbygoogle = { loaded: true, pauseAdRequests: queue.pauseAdRequests, push: ask };
  Array.from(queue).forEach(ask);
})();`;

// What reached Google: views counted (their page URLs) and ads asked for.
// holdLibrary: a promise the AdSense library waits for before it arrives.
async function watchGoogle(page, { holdLibrary } = {}) {
  const seen = { views: [], ads: 0 };
  const script = (body) => (route) =>
    route.fulfill({ contentType: "text/javascript", body });
  await page.route("https://www.googletagmanager.com/**", script(GTAG));
  await page.route(
    "https://pagead2.googlesyndication.com/**",
    async (route) => {
      await holdLibrary;
      return route.fulfill({
        contentType: "text/javascript",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: ADS,
      });
    },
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

// Follow a link in the post to another post without a full load
async function swapToNextPost(page) {
  const link = page.locator(".post-nav a").last();
  await page.evaluate(() => (window.__sameDocument = true));
  const path = new URL(await link.getAttribute("href"), page.url()).pathname;
  await link.click();
  // A swap has no load event of its own to wait for
  await page.waitForURL((url) => url.pathname === path, {
    waitUntil: "commit",
  });
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
}

// Long enough for a request too many, or one too late, to show
const settle = (page) => page.waitForTimeout(1500);

module.exports = {
  TAGS_URL,
  watchGoogle,
  asOrdinaryBrowser,
  swapToNextPost,
  settle,
};

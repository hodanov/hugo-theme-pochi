const { test, expect } = require("./fixtures");

// P7B: image sizes match the content column, the ad slot keeps its space,
// and the search page does not shift when results arrive.

// Same string as layouts/partials/atoms/content_sizes.html
const CONTENT_SIZES =
  "(min-width: 1200px) 672px, (min-width: 768px) calc((100vw - 384px) * 2 / 3 + 128px), calc(100vw - 48px)";

// The width CONTENT_SIZES gives for a viewport width
const contentWidth = (vw) => {
  if (vw >= 1200) return 672;
  if (vw >= 768) return ((vw - 384) * 2) / 3 + 128;
  return vw - 48;
};

test.describe("F-23 CWV layout", () => {
  test("Markdown and featured images use the content column sizes", async ({
    page,
  }) => {
    await page.goto("/posts/p-14-lightbox/");
    await expect(
      page.locator("article .post-body img, article img").first(),
    ).toHaveAttribute("sizes", CONTENT_SIZES);

    await page.goto("/posts/p-03-with-toc/");
    await expect(
      page.locator(".featured-image-wrapper img").first(),
    ).toHaveAttribute("sizes", CONTENT_SIZES);
  });

  for (const width of [375, 1024, 1280]) {
    test(`sizes matches the content column at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/posts/p-14-lightbox/");
      const actual = await page.evaluate(() => {
        // The width the viewport-based sizes are computed against
        const vw = document.documentElement.clientWidth;
        const picture = document.querySelector("article picture");
        return { vw, column: picture.getBoundingClientRect().width };
      });
      // Up to a scrollbar of difference: sizes is computed from 100vw
      expect(Math.abs(actual.column - contentWidth(width))).toBeLessThanOrEqual(
        16,
      );
    });
  }

  test("a 1280px screen at 1x picks an image no wider than 800w", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto("/posts/p-14-lightbox/");
    const img = page.locator("article picture img").first();
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el) => el.currentSrc)).not.toBe("");
    const picked = await img.evaluate((el) => {
      const src = el.currentSrc;
      const sources = [...el.closest("picture").querySelectorAll("source"), el];
      for (const s of sources) {
        for (const cand of (s.getAttribute("srcset") || "").split(",")) {
          const [url, w] = cand.trim().split(/\s+/);
          if (url && src.endsWith(url)) return parseInt(w, 10);
        }
      }
      return null;
    });
    expect(picked).not.toBeNull();
    expect(picked).toBeLessThanOrEqual(800);
    await context.close();
  });

  test("the ad slot keeps its space and hides when unfilled", async ({
    page,
  }) => {
    await page.goto("/posts/p-03-with-toc/");
    // example_site has no ad: insert the markup molecules/ads.html renders
    await page.evaluate(() => {
      const wrapper = document.createElement("div");
      wrapper.className = "ads-wrapper";
      wrapper.innerHTML =
        '<div class="mymenu-thumb mymenu-related-list"><div class="adsense"><ins class="adsbygoogle" style="display:block"></ins></div></div>';
      document.querySelector("#contents").appendChild(wrapper);
    });
    const slot = page.locator(".ads-wrapper .adsense");
    const height = await slot.evaluate((el) =>
      parseFloat(getComputedStyle(el).minBlockSize),
    );
    expect(height).toBe(280);

    await page
      .locator(".ads-wrapper ins.adsbygoogle")
      .evaluate((el) => el.setAttribute("data-ad-status", "unfilled"));
    await expect(page.locator(".ads-wrapper")).toBeHidden();
  });

  test("search results do not shift the page", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__cls += entry.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/search/?q=TOC");
    await expect(
      page.locator("#search-results .post-row").first(),
    ).toBeVisible();
    // Let the observer deliver the last entries
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))),
    );
    const cls = await page.evaluate(() => window.__cls);
    expect(cls).toBeLessThan(0.01);
  });
});

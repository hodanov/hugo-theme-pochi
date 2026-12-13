const { test, expect } = require("./fixtures");

// The home page is a hub (layouts/home.html), one column, top to bottom:
// what the site is (h1, description, the "home" menu's links), the latest
// posts and shorts (a few of each, then a link to the rest), a way to find
// posts (search, categories) and who writes them (the profile). The full,
// paged list of posts is /posts/ (P-02).

const path = (href, baseURL) => new URL(href, baseURL).pathname;

test.describe("P-01 Home", () => {
  test("introduces the site: a visible h1, the description and two links", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/");
    const intro = page.locator(".home-intro");

    await expect(page.locator("h1")).toHaveCount(1);
    await expect(intro.locator("h1")).toBeVisible();
    await expect(intro.locator("h1")).toHaveText("Pochi Example");
    await expect(intro.locator(".home-lead")).toHaveText(
      "Pochi example site for theme E2E tests.",
    );

    // The "home" menu, in its order; the first is the main action
    const actions = intro.locator(".home-actions a");
    await expect(actions).toHaveText(["Read the posts", "About"]);
    expect(path(await actions.nth(0).getAttribute("href"), baseURL)).toBe(
      "/posts/",
    );
    expect(path(await actions.nth(1).getAttribute("href"), baseURL)).toBe(
      "/page/about/",
    );
    await expect(actions.nth(0)).toHaveClass(/home-action--primary/);
    await expect(actions.nth(1)).not.toHaveClass(/home-action--primary/);
    // Easy to tap (WCAG 2.5.8, the theme's 44px)
    for (const action of await actions.all()) {
      expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  });

  test("lists the latest five posts, newest first, then links to all of them", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/");
    const section = page.getByRole("region", { name: "Latest posts" });

    // Cards titled by h3, under the section's h2
    await expect(section.locator(".post-card h3")).toHaveText([
      "Pagination Post 5",
      "Pagination Post 4",
      "Pagination Post 3",
      "Pagination Post 2",
      "Pagination Post 1",
    ]);
    const hrefs = await section
      .locator(".post-card-link")
      .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    for (const href of hrefs) expect(href).not.toContain("/shorts/");

    // The first card's thumbnail is the likely LCP image
    await expect(
      section.locator(".post-row").first().locator("img").first(),
    ).toHaveAttribute("fetchpriority", "high");

    const all = section.getByRole("link", { name: "All posts" });
    expect(path(await all.getAttribute("href"), baseURL)).toBe("/posts/");
  });

  test("shows the latest three shorts, threads folded, then links to all of them", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/");
    const section = page.getByRole("region", { name: "Latest shorts" });

    // First shorts only (and one whose thread is gone), newest first, as
    // on the shorts list
    const entries = section.locator(".short-list > .short");
    const permalinks = await entries.evaluateAll((els) =>
      els.map((el) =>
        el
          .querySelector(":scope > .short-meta .short-permalink")
          .getAttribute("href"),
      ),
    );
    expect(permalinks.map((href) => path(href, baseURL))).toEqual([
      "/shorts/2026-01-06-0800/",
      "/shorts/2026-01-04-2100/",
      "/shorts/2026-01-03-1200/",
    ]);
    await expect(entries.locator(":scope > h3")).toHaveCount(3);

    // A thread's follow-ups are folded under its first short, one level
    // down (h4)
    const thread = entries.nth(2).locator("details.short-thread");
    await expect(thread).not.toHaveAttribute("open", /.*/);
    await expect(thread.locator(".short > h4")).toHaveCount(2);

    const all = section.getByRole("link", { name: "All shorts" });
    expect(path(await all.getAttribute("href"), baseURL)).toBe("/shorts/");
  });

  test("finds posts: the search form and the categories with their counts", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/");
    const section = page.getByRole("region", { name: "Find posts" });

    await expect(section.getByRole("search")).toHaveCount(1);
    // Most posts first
    const categories = section.locator(".home-categories a");
    await expect(categories.first()).toHaveText(/^News \(\d+\)$/);
    expect(path(await categories.first().getAttribute("href"), baseURL)).toBe(
      "/categories/news/",
    );
  });

  test("is one column: no sidebars and no pagination", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.locator("#sidebar-left, #sidebar, #sidebar-right"),
    ).toHaveCount(0);
    // Not paged: /posts/ is. (The build has no /page/2/ any more; the dev
    // server answers it with the home page, so it is not checked here.)
    await expect(page.locator(".pagination-index")).toHaveCount(0);
  });

  test("headings go one level at a time: h1, a h2 per section, h3 per item", async ({
    page,
  }) => {
    await page.goto("/");
    const levels = await page
      .locator("#contents")
      .evaluate((el) =>
        [...el.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) =>
          Number(h.tagName[1]),
        ),
      );
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i] - levels[i - 1], `heading ${i}`).toBeLessThanOrEqual(1);
    }
  });

  // The example site sets no profile for English (so its sidebars stay as
  // they are); the section is left out
  test("leaves the profile out when the site has none", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".home-profile")).toHaveCount(0);
  });
});

test.describe("P-01 Home (ja)", () => {
  // The one ja short is a machine-translated one: the section lists it like
  // any other
  test("is in Japanese, with the profile and the one translated short", async ({
    page,
  }) => {
    await page.goto("/ja/");
    await expect(
      page.getByRole("region", { name: "最新の記事" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "記事を探す" }),
    ).toBeVisible();
    const shorts = page.getByRole("region", { name: "最新のショート" });
    await expect(shorts.locator(".short")).toHaveCount(1);
    await expect(shorts).toContainText("レジストラ");

    const profile = page.getByRole("region", { name: "プロフィール" });
    await expect(profile).toContainText("Pochi");
    await expect(profile.getByRole("link")).not.toHaveCount(0);
  });
});

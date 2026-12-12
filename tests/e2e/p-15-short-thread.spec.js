const { test, expect } = require("./fixtures");

// Threads: a short with `thread: <id>` follows the short with that id (one
// level, no replies to replies). The list shows the first short only, with
// its follow-ups behind a <details> that opens and closes at once (no
// motion). A short's own page shows the whole thread, the short itself as
// the h1. A follow-up whose thread is gone stands on its own.

const ROOT = "/shorts/2026-01-03-1200/";
const FIRST = "/shorts/2026-01-05-0900/";
const LAST = "/shorts/2026-01-05-1000/";
const ORPHAN = "/shorts/2026-01-06-0800/";

const topLevel = (page, baseURL) =>
  page
    .locator(".short-list > .short")
    .evaluateAll(
      (els, base) =>
        els.map(
          (el) =>
            new URL(
              el
                .querySelector(":scope > .short-meta .short-permalink")
                .getAttribute("href"),
              base,
            ).pathname,
        ),
      baseURL,
    );

test.describe("P-15 Short threads", () => {
  test("the list shows the first short, its follow-ups folded away", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/shorts/");

    const listed = await topLevel(page, baseURL);
    expect(listed).toContain(ROOT);
    expect(listed).not.toContain(FIRST);
    expect(listed).not.toContain(LAST);
    // Its thread is gone, so it stands on its own
    expect(listed).toContain(ORPHAN);

    const root = page.locator(".short-list > .short", {
      has: page.locator(`:scope > .short-meta a[href="${ROOT}"]`),
    });
    const thread = root.locator("details.short-thread");
    await expect(thread).toHaveCount(1);
    await expect(thread).not.toHaveAttribute("open");
    await expect(thread.locator("summary")).toHaveText("2 more in thread");

    const replies = thread.locator(".short-thread-list .short");
    await expect(replies).toHaveCount(2);
    await expect(replies.first()).toBeHidden();

    // The orphan and the other shorts have no thread
    await expect(page.locator("details.short-thread")).toHaveCount(1);
  });

  test("the thread opens and closes at once, by click and by keyboard", async ({
    page,
  }) => {
    await page.goto("/shorts/");
    const thread = page.locator("details.short-thread");
    const summary = thread.locator("summary");
    const replies = thread.locator(".short-thread-list .short");

    // No motion: the chevron flips and the content shows without a
    // transition (::details-content is where an open animation would go).
    // The summary keeps the hover feedback every link and button has.
    const noTransition = (duration) =>
      duration.split(",").every((d) => parseFloat(d) === 0);
    expect(
      noTransition(
        await summary
          .locator(".icon")
          .evaluate((el) => getComputedStyle(el).transitionDuration),
      ),
    ).toBe(true);
    expect(
      noTransition(
        await thread.evaluate(
          (el) => getComputedStyle(el, "::details-content").transitionDuration,
        ),
      ),
    ).toBe(true);

    await summary.click();
    await expect(thread).toHaveAttribute("open");
    await expect(replies).toHaveText([
      /stay on one file system/,
      /The last word in the thread/,
    ]);
    await expect(replies.first()).toBeVisible();

    await summary.click();
    await expect(thread).not.toHaveAttribute("open");
    await expect(replies.first()).toBeHidden();

    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(thread).toHaveAttribute("open");
    await page.keyboard.press("Enter");
    await expect(thread).not.toHaveAttribute("open");
  });

  test("the first short's page shows the whole thread, itself as the h1", async ({
    page,
  }) => {
    await page.goto(ROOT);

    const entries = page.locator(".short-thread-view > .short");
    await expect(entries).toHaveCount(3);
    await expect(entries.nth(0)).toHaveAttribute("aria-current", "true");
    await expect(entries.nth(0).locator(":scope > h1")).toHaveText(
      /^Handy one-liner/,
    );
    await expect(entries.nth(1).locator(":scope > h2")).toHaveCount(1);
    await expect(entries.nth(2).locator(":scope > h2")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveCount(1);
    // Not folded on its own page
    await expect(page.locator("details.short-thread")).toHaveCount(0);
    await expect(page.locator("[data-share-button]")).toHaveCount(1);
  });

  test("a follow-up's page shows the thread from the start, itself current", async ({
    page,
  }) => {
    await page.goto(FIRST);

    const entries = page.locator(".short-thread-view > .short");
    await expect(entries).toHaveCount(3);
    await expect(entries.nth(0).locator(".short-body")).toContainText(
      "Handy one-liner",
    );
    await expect(entries.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1);

    const h1 = page.locator("h1");
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText(/^A follow-up in the thread/);
    expect(await page.title()).toMatch(/^A follow-up in the thread/);

    // The share button belongs to the short this page is about
    const share = page.locator("[data-share-button]");
    await expect(share).toHaveCount(1);
    await expect(entries.nth(1).locator("[data-share-button]")).toHaveCount(1);
  });

  test("an orphan's page is a plain short", async ({ page }) => {
    await page.goto(ORPHAN);
    await expect(page.locator(".short-thread-view")).toHaveCount(0);
    await expect(page.locator("h1")).toHaveText(/^A follow-up whose thread/);
  });
});

test.describe("P-15 Shorts avatar", () => {
  test("the list heading has the avatar; a short's page does not", async ({
    page,
  }) => {
    await page.goto("/shorts/");
    const avatar = page.locator(".shorts-header img.shorts-avatar");
    await expect(avatar).toHaveCount(1);
    // Decorative: the heading names the list
    await expect(avatar).toHaveAttribute("alt", "");
    await expect(avatar).toHaveAttribute("src", /favicon\.svg$/);
    await expect(avatar).toHaveAttribute("width", "48");
    await expect(avatar).toHaveAttribute("height", "48");
    await expect(page.locator(".shorts-header h1")).toHaveText("Shorts");

    await page.goto(ROOT);
    await expect(page.locator(".shorts-avatar")).toHaveCount(0);
  });
});

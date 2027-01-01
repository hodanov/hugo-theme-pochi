const { test, expect } = require("./fixtures");

test.describe("P-03 Post with TOC", () => {
  test("toc sidebar is shown for posts with headings", async ({ page }) => {
    await page.goto("/posts/p-03-with-toc/");

    await expect(page.locator(".main-content")).toBeVisible();
    await expect(page).toHaveTitle(/.+/);

    const tocSidebar = page.locator("#sidebar-right .table-of-contents");
    await expect(tocSidebar).toBeVisible();
    await expect(page.locator(".toc-fold")).toBeHidden();
  });

  test("on mobile the toc is folded, opens, and leads to a heading", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/posts/p-03-with-toc/");

    const fold = page.locator(".toc-fold");
    const link = fold.getByRole("link", { name: "Section B", exact: true });
    await expect(
      page.locator("#sidebar-right .table-of-contents"),
    ).toBeHidden();
    await expect(link).toBeHidden();

    await fold.locator("summary").press("Enter");
    await expect(fold.getByRole("navigation")).toHaveAccessibleName(
      "Table of Contents",
    );
    await link.click();
    await expect(page.locator("#section-b")).toBeFocused();
    await expect(page.locator("#section-b")).toBeInViewport();
  });
});

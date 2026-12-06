const { test, expect } = require("./fixtures");

test.describe("F-17 View Transitions", () => {
  test("view transitions data attribute is present", async ({ page }) => {
    await page.goto("/");

    const vt = await page.locator("body").getAttribute("data-view-transitions");
    expect(vt).toBe("true");
  });

  test("prefers-reduced-motion disables VT animation duration", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    // Verify the CSS rule sets animation-duration to 0s for VT pseudo-elements.
    // The rule sits inside @layer, so walk nested rules.
    const rule = await page.evaluate(() => {
      const walk = function* (rules) {
        for (const r of rules) {
          yield r;
          if (r.cssRules) yield* walk(r.cssRules);
        }
      };
      for (const sheet of document.styleSheets) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch (_) {
          continue;
        }
        for (const r of walk(rules)) {
          if (
            r instanceof CSSStyleRule &&
            r.selectorText.includes("::view-transition-group(*)") &&
            r.parentRule instanceof CSSMediaRule &&
            r.parentRule.conditionText === "(prefers-reduced-motion: reduce)"
          ) {
            return {
              duration: r.style.getPropertyValue("animation-duration"),
              // Check that the media query matches in this context
              matches: window.matchMedia(r.parentRule.conditionText).matches,
            };
          }
        }
      }
      return null;
    });
    expect(rule).toEqual({ duration: "0s", matches: true });
  });

  test.describe("transition kinds", () => {
    // Records every value <html data-vt> takes, so a test can tell which
    // kind of transition ran and that the attribute was cleared after it.
    const recordVtKinds = (page) =>
      page.evaluate(() => {
        window.__pochiVtKinds = [];
        new MutationObserver(() => {
          window.__pochiVtKinds.push(
            document.documentElement.getAttribute("data-vt"),
          );
        }).observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-vt"],
        });
      });

    test("the theme toggle runs as a theme transition", async ({ page }) => {
      await page.goto("/");
      await recordVtKinds(page);

      await page.locator("#theme-toggle-switch").click();
      await page.waitForFunction(
        () => !document.documentElement.hasAttribute("data-vt"),
      );

      const kinds = await page.evaluate(() => window.__pochiVtKinds);
      expect(kinds).toEqual(["theme", null]);
    });

    test("an OS color scheme change runs as a theme transition", async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto("/");
      await recordVtKinds(page);

      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() =>
        document.documentElement.classList.contains("dark"),
      );
      await page.waitForFunction(
        () => !document.documentElement.hasAttribute("data-vt"),
      );

      const kinds = await page.evaluate(() => window.__pochiVtKinds);
      expect(kinds).toEqual(["theme", null]);
    });

    test("full page loads do not opt in to cross-document transitions", async ({
      page,
    }) => {
      await page.goto("/");
      const found = await page.evaluate(() => {
        const walk = function* (rules) {
          for (const r of rules) {
            yield r;
            if (r.cssRules) yield* walk(r.cssRules);
          }
        };
        for (const sheet of document.styleSheets) {
          for (const r of walk(sheet.cssRules)) {
            if (/^@view-transition\b/.test(r.cssText)) return r.cssText;
          }
        }
        return null;
      });
      expect(found).toBeNull();
    });
  });
});

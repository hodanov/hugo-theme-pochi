const { test, expect } = require("./fixtures");

// params.search.provider: "fuse" (the default) searches index.json in the
// page; "hybrid" puts the site's search by meaning (params.search.endpoint)
// first and the keyword results it did not find after it; "api" shows the
// endpoint's results only. Either falls back to the keyword search when the
// endpoint fails or is slow. The example site keeps the default, so the
// page is rewritten here as a site with the endpoint set would serve it.

const ENDPOINT = "/api/search";

async function withProvider(page, provider) {
  await page.route("**/search/?q=*", async (route) => {
    const res = await route.fetch();
    const html = (await res.text())
      .replace(/<script src="\/livereload\.js[^>]*><\/script>/, "")
      .replace(
        'data-pochi-search-provider="fuse"',
        `data-pochi-search-provider="${provider}" data-pochi-search-endpoint="${ENDPOINT}"`,
      );
    await route.fulfill({ response: res, body: html });
  });
}

// Answers the endpoint, and records what it was asked
async function mockSearch(page, { status = 200, results = [], delay = 0 }) {
  const asked = [];
  await page.route(`**${ENDPOINT}?*`, async (route) => {
    asked.push(new URL(route.request().url()).searchParams);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    await route
      .fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(status === 200 ? { results } : { error: "x" }),
      })
      .catch(() => {}); // the page gave up waiting
  });
  return asked;
}

const hit = (path, title, summary = "Found by meaning.") => ({
  title,
  url: `http://127.0.0.1:10391${path}`,
  publishDate: "2024-03-01T09:00:00+09:00",
  summary,
  section: "",
  score: 0.7,
});

async function search(page, query) {
  await page.goto(`/search/?q=${encodeURIComponent(query)}`);
  await expect(page.locator(".search-loading")).toBeHidden();
}

const titles = (page) =>
  page.locator("#search-results .post-card-link").allTextContents();

test.describe("F-26 Search provider", () => {
  test("fuse (the default) asks no endpoint", async ({ page }) => {
    const asked = await mockSearch(page, {});
    await search(page, "TOC");
    expect(await titles(page)).toContain("Post With TOC");
    expect(asked).toHaveLength(0);
  });

  test("hybrid: by meaning first, then the keyword results it did not find", async ({
    page,
  }) => {
    await withProvider(page, "hybrid");
    const asked = await mockSearch(page, {
      results: [
        hit("/posts/p-15-code-copy/", "Post With Code Blocks"),
        hit("/posts/p-03-with-toc/", "Post With TOC"),
      ],
    });
    await search(page, "TOC");

    const got = await titles(page);
    expect(got.slice(0, 2)).toEqual(["Post With Code Blocks", "Post With TOC"]);
    // A keyword result is not shown twice
    expect(got.filter((t) => t === "Post With TOC")).toHaveLength(1);
    expect(got).toContain("Post Without TOC");

    expect(asked).toHaveLength(1);
    expect(asked[0].get("q")).toBe("TOC");
    expect(asked[0].get("lang")).toBe("en");
    expect(asked[0].get("limit")).toBe("10");
    await expect(page.locator("#search-status")).toHaveText(
      new RegExp(`^${got.length}\\b`),
    );
  });

  test("hybrid: a result by meaning shows as the page's card, with its date", async ({
    page,
  }) => {
    await withProvider(page, "hybrid");
    await mockSearch(page, {
      results: [hit("/posts/p-15-code-copy/", "Post With Code Blocks")],
    });
    await search(page, "no-keyword-matches-this");
    const row = page.locator("#search-results .post-row").first();
    await expect(row.locator(".post-card-link")).toHaveAttribute(
      "href",
      /\/posts\/p-15-code-copy\/$/,
    );
    await expect(row.locator("time").first()).toHaveAttribute(
      "datetime",
      /^\d{4}-\d{2}-\d{2}$/,
    );
    await expect(page.locator(".search-results-help")).toBeHidden();
  });

  test("hybrid: a post the index does not hold yet is shown from the endpoint", async ({
    page,
  }) => {
    await withProvider(page, "hybrid");
    await mockSearch(page, {
      results: [hit("/posts/brand-new/", "A Brand New Post", "Its summary.")],
    });
    await search(page, "no-keyword-matches-this");
    const row = page.locator("#search-results .post-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("A Brand New Post");
    await expect(row).toContainText("Its summary.");
    await expect(row.locator("time").first()).toHaveAttribute(
      "datetime",
      "2024-03-01",
    );
  });

  test("hybrid: nothing either way says so and suggests what to try", async ({
    page,
  }) => {
    await withProvider(page, "hybrid");
    await mockSearch(page, { results: [] });
    await search(page, "no-keyword-matches-this");
    await expect(page.locator(".search-results-empty")).toHaveCount(1);
    await expect(page.locator(".search-results-help")).toBeVisible();
  });

  test("hybrid: a slow endpoint is not waited for", async ({ page }) => {
    await withProvider(page, "hybrid");
    await mockSearch(page, {
      delay: 5000,
      results: [hit("/posts/p-15-code-copy/", "Post With Code Blocks")],
    });
    const start = Date.now();
    await search(page, "TOC");
    expect(Date.now() - start).toBeLessThan(4500);
    const got = await titles(page);
    expect(got).toContain("Post With TOC");
    expect(got).not.toContain("Post With Code Blocks");
  });

  test("api: the endpoint's results only", async ({ page }) => {
    await withProvider(page, "api");
    await mockSearch(page, {
      results: [hit("/posts/p-15-code-copy/", "Post With Code Blocks")],
    });
    await search(page, "TOC");
    expect(await titles(page)).toEqual(["Post With Code Blocks"]);
  });

  test.describe("a failing endpoint", () => {
    // The browser reports the mocked error response as a failed load
    test.use({
      allowedConsoleErrors: [
        /^Failed to load resource: the server responded with a status of \d{3}/,
      ],
    });

    for (const provider of ["hybrid", "api"]) {
      test(`${provider}: falls back to the keyword search`, async ({
        page,
      }) => {
        await withProvider(page, provider);
        await mockSearch(page, { status: 503 });
        await search(page, "TOC");
        expect(await titles(page)).toContain("Post With TOC");
      });
    }
  });
});

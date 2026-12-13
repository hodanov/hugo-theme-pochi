const { test, expect } = require("./fixtures");

test.describe("P-11 Search index", () => {
  test("index.json returns array with items", async ({ request }) => {
    const res = await request.get("/index.json");
    expect(res.ok()).toBeTruthy();

    const data = await res.json();
    expect(Array.isArray(data)).toBeTruthy();
    expect(data.length).toBeGreaterThan(0);
  });

  // Shorts are searchable too. They may have no title, so the index names
  // them by the start of their text, says which ones it named so
  // ("untitled"), and which section each entry is from.
  test("every entry has a title and a section", async ({ request }) => {
    const data = await (await request.get("/index.json")).json();
    for (const entry of data) {
      expect(entry.title, entry.permalink).toBeTruthy();
      expect(entry.section, entry.permalink).toBeTruthy();
    }

    const shorts = data.filter((entry) => entry.section === "shorts");
    expect(shorts).toHaveLength(8);
    const byPath = (path) => data.find((e) => e.permalink.endsWith(path));
    const untitled = byPath("/shorts/2026-01-01-0900/");
    expect(untitled.title).toMatch(/^Moved the example domain/);
    expect(untitled.untitled).toBe(true);
    expect(byPath("/shorts/2026-01-02-0800/").untitled).toBe(false);
    expect(byPath("/posts/p-03-with-toc/").untitled).toBe(false);
    expect(data.some((entry) => entry.section === "posts")).toBeTruthy();
  });
});

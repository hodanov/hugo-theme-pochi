const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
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

  // Hugo writes ’ " & < in a page as entities (&rsquo; &quot; &amp; &lt;).
  // The summary and the text hold the characters: the search page escapes
  // what it shows (render() in main.js), so an entity would be shown as
  // written, and Fuse would match a word by an entity's name.
  test("the summary and text hold no HTML entity", async ({ request }) => {
    const entity = /&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i;
    for (const path of ["/index.json", "/ja/index.json"]) {
      const data = await (await request.get(path)).json();
      for (const entry of data) {
        for (const key of ["summary", "contents"]) {
          expect(entry[key], `${entry.permalink} ${key}`).not.toMatch(entity);
        }
      }
    }

    const data = await (await request.get("/index.json")).json();
    const byPath = (path) => data.find((e) => e.permalink.endsWith(path));
    expect(byPath("/shorts/2026-01-01-0900/").summary).toContain(
      "the registrar’s guide",
    );
    expect(byPath("/posts/p-19-image-size/").summary).toContain(
      "raw <img> HTML",
    );
  });

  // hugo server keeps a page's Scratch over its rebuilds: an index collected
  // there held every page once more after each save. Runs on a server of its
  // own with a copy of the site, so that no other test sees the rebuild.
  test("a server rebuild adds no entry twice", async ({ request }) => {
    const themeRoot = path.resolve(__dirname, "../..");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pochi-index-"));
    const site = path.join(dir, "site");
    const port = process.env.E2E_REBUILD_PORT || "10393";
    const url = `http://127.0.0.1:${port}`;
    const index = async () => {
      const res = await request.get(`${url}/index.json`).catch(() => null);
      return res?.ok() ? res.json() : [];
    };
    let server;
    try {
      fs.cpSync(path.join(themeRoot, "example_site"), site, {
        recursive: true,
        filter: (src) => !["public", "resources"].includes(path.basename(src)),
      });
      const args = ["serve", "-s", site, "--renderToMemory"];
      args.push("--themesDir", path.dirname(themeRoot));
      args.push("-t", path.basename(themeRoot), "--disableFastRender");
      args.push("--bind", "127.0.0.1", "--port", port, "--baseURL", url);
      server = spawn("hugo", args, { stdio: "ignore" });
      await expect
        .poll(async () => (await index()).length, { timeout: 30000 })
        .toBeGreaterThan(0);

      const post = path.join(site, "content/posts/p-03-with-toc/index.md");
      fs.appendFileSync(post, "\n\nrebuilt-by-the-test\n");
      const rebuilt = (entry) => entry.contents.includes("rebuilt-by-the-test");
      await expect
        .poll(async () => (await index()).some(rebuilt), { timeout: 20000 })
        .toBe(true);

      const links = (await index()).map((entry) => entry.permalink);
      expect(links).toHaveLength(new Set(links).size);
    } finally {
      server?.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

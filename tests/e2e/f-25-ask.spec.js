const { test, expect } = require("./fixtures");

// The ask page (layouts/_default/ask.html, js/ask.js) against a mocked
// endpoint (params.ask.endpoint is /api/ask in the example site, which sets
// no Turnstile site key, so no token is sent).
const ANSWERED = {
  status: "answered",
  answer: "Hugo builds it [1]. The table of contents comes from headings [2].",
  sources: [
    {
      n: 1,
      title: "P-03 With TOC",
      url: "/posts/p-03-with-toc/",
      section: "Setup",
      publishDate: "2024-05-03T09:00:00+09:00",
      kind: "post",
    },
    {
      n: 2,
      title: "P-04 No TOC",
      url: "/posts/p-04-no-toc/",
      section: "",
      publishDate: "2024-05-04T09:00:00+09:00",
      kind: "short",
    },
  ],
};

const RELATED = [
  {
    title: "P-03 With TOC",
    url: "/posts/p-03-with-toc/",
    publishDate: "2024-05-03T09:00:00+09:00",
  },
];

// Answers every question with `reply` ({status, body}) and keeps what was sent
async function mockAsk(page, reply) {
  const sent = [];
  await page.route("**/api/ask", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: reply.status ?? 200,
      contentType: "application/json",
      body: JSON.stringify(reply.body ?? {}),
    });
  });
  return sent;
}

async function ask(page, question) {
  await page.getByRole("textbox", { name: /Question/ }).fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
}

// The example site sets no site key: the page is given one, and the box the
// template adds with it, and Turnstile is a stub that records how it was
// set up. Its token comes at once, or with `late` when the test calls
// window.__issue(token). hugo server's live reload is dropped: from a
// fulfilled response, Chromium blocks its local WebSocket.
async function withTurnstile(page, { late = false } = {}) {
  await page.route("**/page/ask/", async (route) => {
    const res = await route.fetch();
    const html = (await res.text())
      .replace(/<script src="\/livereload\.js[^>]*><\/script>/, "")
      .replace('data-sitekey=""', 'data-sitekey="test-site-key"')
      .replace(
        '<p id="ask-count"',
        '<div class="ask-check" data-pochi-ask-check></div><p id="ask-count"',
      );
    await route.fulfill({ response: res, body: html });
  });
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.turnstile = {
        render(el, opts) {
          window.__turnstile = opts;
          window.__checks = (window.__checks ?? 0) + 1;
          el.append(Object.assign(document.createElement("div"), { id: "ts" }));
          if (${late}) window.__issue = opts.callback;
          else setTimeout(() => opts.callback("tok"));
          return 1;
        },
        remove() {
          document.getElementById("ts").remove();
        },
      };`,
    }),
  );
}

test.describe("F-25 Ask", () => {
  test("shows the form with the page's text as its lead", async ({ page }) => {
    await page.goto("/page/ask/");

    await expect(page.locator("h1")).toHaveText("Ask");
    await expect(page.locator(".main-content")).toContainText(
      "answered from the posts",
    );
    // Not an article: the page is the form, from edge to edge
    await expect(page.locator(".main-content article")).toHaveCount(0);
    const question = page.getByRole("textbox", {
      name: "Question (up to 200 characters)",
    });
    await expect(question).toBeVisible();
    // The counter describes the field
    await expect(question).toHaveAccessibleDescription("200 characters left");
    await expect(
      page.getByRole("button", { name: "Ask", exact: true }),
    ).toBeVisible();
  });

  test("counts characters and refuses a question that is too long", async ({
    page,
  }) => {
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    const question = page.getByRole("textbox", { name: /Question/ });
    const count = page.locator("[data-pochi-ask-count]");

    await question.fill("Hello");
    await expect(count).toHaveText("195 characters left");
    // Characters, not UTF-16 units
    await question.fill("😀".repeat(3));
    await expect(count).toHaveText("197 characters left");

    await question.fill("a".repeat(205));
    await expect(count).toHaveText("5 characters over the limit of 200");
    await expect(count).toHaveAttribute("data-over", "");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText(
      "5 characters over the limit of 200",
    );
    expect(sent).toHaveLength(0);
  });

  test("asks for a question before sending", async ({ page }) => {
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");

    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Enter a question.");
    await expect(page.getByRole("textbox", { name: /Question/ })).toBeFocused();
    expect(sent).toHaveLength(0);
  });

  test("shows the answer with its [n] linked to the sources", async ({
    page,
  }) => {
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await ask(page, "  How is the site built?  ");

    expect(sent).toEqual([{ question: "How is the site built?", lang: "en" }]);
    const result = page.locator("[data-pochi-ask-result]");
    // The question heads its answer; focus moves there, as a page change
    // moves it to the h1
    await expect(
      result.getByRole("heading", { level: 2, name: "How is the site built?" }),
    ).toBeFocused();
    await expect(result.locator(".ask-answer")).toHaveText(ANSWERED.answer);

    const marker = result.getByRole("link", { name: "[1]" });
    await expect(marker).toHaveAttribute("href", "#ask-source-1");
    const sources = result.getByRole("list");
    await expect(
      result.getByRole("heading", { level: 3, name: "Posts it rests on" }),
    ).toBeVisible();
    const first = sources.locator("#ask-source-1");
    // The card's number is for the eye; its name starts with the title
    await expect(first.getByRole("link")).toHaveAccessibleName(
      /^P-03 With TOC/,
    );
    await expect(first.getByRole("link")).toHaveAttribute(
      "href",
      "/posts/p-03-with-toc/",
    );
    await expect(first).toContainText("Setup");
    await expect(sources.locator("#ask-source-2")).toBeVisible();
    // The [n] jumps to its source (main.js moves focus there)
    await marker.click();
    await expect(first).toBeFocused();
    await expect(page.getByRole("status")).toHaveText("");
  });

  // The question shrinks to a heading and the answer's place, with a
  // placeholder, comes into view at once, so the wait and then the answer are
  // seen without scrolling.
  test("brings the answer's place into view when sending", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    let release;
    const held = new Promise((r) => (release = r));
    await page.route("**/api/ask", async (route) => {
      await held;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(ANSWERED),
      });
    });
    await page.goto("/page/ask/");
    await ask(page, "How is the site built?");

    const output = page.locator("[data-pochi-ask-output]");
    const result = page.locator("[data-pochi-ask-result]");
    await expect(page.getByRole("status")).toHaveText(
      "Looking through the posts and writing an answer…",
    );
    await expect(result.locator(".ask-skeleton")).toBeVisible();
    // The keyboard closes, and the question and the answer's place are in view
    await expect(
      page.getByRole("textbox", { name: /Question/ }),
    ).not.toBeFocused();
    await expect(output).toBeInViewport();
    await expect(result.locator(".ask-pending")).toBeInViewport();
    await expect(page.getByRole("list", { name: "Try asking" })).toBeHidden();

    release();
    const heading = result.getByRole("heading", {
      level: 2,
      name: "How is the site built?",
    });
    await expect(heading).toBeFocused();
    await expect(result.locator(".ask-skeleton")).toHaveCount(0);
    await expect(result.locator(".ask-answer")).toBeInViewport();
  });

  // Turnstile shows its box only when it must ask the reader something
  // (appearance interaction-only); its token goes with the question.
  test("runs the Turnstile check out of sight and sends its token", async ({
    page,
  }) => {
    await withTurnstile(page);
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await expect
      .poll(() => page.evaluate(() => window.__turnstile?.appearance))
      .toBe("interaction-only");
    expect(await page.evaluate(() => window.__turnstile.sitekey)).toBe(
      "test-site-key",
    );

    await ask(page, "How is the site built?");
    await expect(page.locator(".ask-answer")).toBeVisible();
    expect(sent[0].token).toBe("tok");
  });

  // Sent before the check is done (the reader is quick, or Turnstile asks
  // them something): the question waits for the token and then goes.
  test("a question sent before the check waits for it", async ({ page }) => {
    await withTurnstile(page, { late: true });
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await expect
      .poll(() => page.evaluate(() => typeof window.__issue))
      .toBe("function");

    await ask(page, "How is the site built?");
    await expect(page.getByRole("status")).toHaveText(
      "Please wait until the check that you are not a robot is done.",
    );
    expect(sent).toHaveLength(0);
    await page.evaluate(() => window.__issue("late-tok"));
    await expect(page.locator(".ask-answer")).toBeVisible();
    expect(sent).toEqual([
      { question: "How is the site built?", lang: "en", token: "late-tok" },
    ]);
  });

  // The next check may show its box: not over the answer being read, but when
  // the reader turns to the question again.
  test("the next check waits until the reader asks again", async ({ page }) => {
    await withTurnstile(page);
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    const checks = () => page.evaluate(() => window.__checks);
    await expect.poll(checks).toBe(1);
    await ask(page, "How is the site built?");
    await expect(page.locator(".ask-answer")).toBeVisible();
    await expect(page.locator("[data-pochi-ask-check]")).toBeEmpty();
    expect(await checks()).toBe(1);

    await page.getByRole("textbox", { name: /Question/ }).focus();
    await expect.poll(checks).toBe(2);
    await ask(page, "How is it deployed?");
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].token).toBe("tok");
    // Sent without touching the field: the check is made, then it goes
    await expect(page.locator(".ask-answer")).toBeVisible();
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect.poll(() => sent.length).toBe(3);
    expect(await checks()).toBe(3);
  });

  // The question is typed at the size of a heading and becomes the heading of
  // its answer: it stays in the field, above the answer, and is not shown
  // twice. The h2 with the same words is for screen readers.
  test("the question heads its answer and can be edited", async ({ page }) => {
    await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await ask(page, "How is the site built?");

    const result = page.locator("[data-pochi-ask-result]");
    const question = page.getByRole("textbox", { name: /Question/ });
    const heading = result.getByRole("heading", { level: 2 });
    await expect(result.locator(".ask-answer")).toBeVisible();
    await expect(question).toHaveValue("How is the site built?");
    expect((await question.boundingBox()).y).toBeLessThan(
      (await result.boundingBox()).y,
    );
    await expect(heading).toHaveClass(/u-visually-hidden/);
    // Edited, the field no longer says what was answered: the heading does
    await question.fill("How is the site deployed?");
    await expect(heading).toHaveText("How is the site built?");
    await expect(heading).not.toHaveClass(/u-visually-hidden/);
    await question.fill("How is the site built?");
    await expect(heading).toHaveClass(/u-visually-hidden/);
  });

  test("each source says what it is and when it is from", async ({ page }) => {
    await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await ask(page, "How is the site built?");

    const link = (n) => page.locator(`#ask-source-${n}`).getByRole("link");
    await expect(link(1)).toContainText("P-03 With TOC");
    await expect(link(1)).toContainText("Post · Setup · May 3, 2024");
    await expect(link(2)).toContainText("Short · May 4, 2024");
  });

  test("a source that is a page says so, with no date", async ({ page }) => {
    const about = {
      n: 1,
      title: "About",
      url: "/page/about/",
      section: "",
      publishDate: "",
      kind: "page",
    };
    await mockAsk(page, {
      body: { status: "answered", answer: "A blog [1].", sources: [about] },
    });
    await page.goto("/page/ask/");
    await ask(page, "What is this blog about?");
    await expect(page.locator("#ask-source-1 .ask-post-meta")).toHaveText(
      "Page",
    );
  });

  test("an answer always says that it can be wrong", async ({ page }) => {
    await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await ask(page, "How is the site built?");
    await expect(page.locator(".ask-caution")).toContainText("can be wrong");
  });

  test("a marker points out its source beside the answer", async ({ page }) => {
    await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    await ask(page, "How is the site built?");

    const marker = page.getByRole("link", { name: "[2]" });
    const source = page.locator("#ask-source-2");
    await marker.hover();
    await expect(source).toHaveAttribute("data-active", "");
    await page.mouse.move(0, 0);
    await expect(source).not.toHaveAttribute("data-active");
    await marker.focus();
    await expect(source).toHaveAttribute("data-active", "");
    // In view already: focus moves there and the page stays where it is
    const before = await page.evaluate(() => window.scrollY);
    await marker.click();
    await expect(source).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test("another question starts over", async ({ page }) => {
    await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    const another = page.getByRole("button", { name: "Ask another question" });
    await expect(another).toBeHidden();
    await ask(page, "How is the site built?");
    await another.click();

    const question = page.getByRole("textbox", { name: /Question/ });
    await expect(question).toHaveValue("");
    await expect(question).toBeFocused();
    await expect(page.locator("[data-pochi-ask-result]")).toBeHidden();
    await expect(page.getByRole("list", { name: "Try asking" })).toBeVisible();
    await expect(another).toBeHidden();
  });

  test("asks one of the example questions in one click", async ({ page }) => {
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");

    const examples = page.getByRole("list", { name: "Try asking" });
    await expect(examples.getByRole("button")).toHaveCount(2);
    await examples
      .getByRole("button", { name: "How is the table of contents made?" })
      .click();
    await expect(page.locator(".ask-answer")).toBeVisible();
    expect(sent).toEqual([
      { question: "How is the table of contents made?", lang: "en" },
    ]);
    await expect(page.getByRole("textbox", { name: /Question/ })).toHaveValue(
      "How is the table of contents made?",
    );
  });

  test("the examples follow the page's language", async ({ page }) => {
    await page.goto("/ja/page/ask/");
    await expect(
      page
        .getByRole("list", { name: "たとえば" })
        .getByRole("button", { name: "目次はどうやって作られる？" }),
    ).toBeVisible();
  });

  test("sends with Ctrl+Enter; Enter alone is a new line", async ({ page }) => {
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/ask/");
    const question = page.getByRole("textbox", { name: /Question/ });
    await question.fill("How is the site built?");
    await question.press("Enter");
    await expect(question).toHaveValue("How is the site built?\n");
    expect(sent).toHaveLength(0);
    await question.press("Control+Enter");
    await expect(page.locator(".ask-answer")).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test("puts the model's text in as text, never as HTML", async ({ page }) => {
    await mockAsk(page, {
      body: {
        ...ANSWERED,
        answer: '<img src=x onerror="window.__pwned=1"> [1]',
      },
    });
    await page.goto("/page/ask/");
    await ask(page, "Break it");

    const answer = page.locator(".ask-answer");
    await expect(answer).toContainText("<img src=x");
    await expect(answer.locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });

  test("no answer: says so and lists the nearest posts", async ({ page }) => {
    await mockAsk(page, { body: { status: "not_found", related: RELATED } });
    await page.goto("/page/ask/");
    await ask(page, "What is the weather tomorrow?");

    const result = page.locator("[data-pochi-ask-result]");
    await expect(
      result.getByRole("heading", {
        level: 2,
        name: "What is the weather tomorrow?",
      }),
    ).toBeFocused();
    await expect(result.getByRole("paragraph").first()).toHaveText(
      "No answer was found in the posts.",
    );
    await expect(
      result.getByRole("heading", { name: "Posts that may be close" }),
    ).toBeVisible();
    await expect(
      result.getByRole("link", { name: "P-03 With TOC" }),
    ).toBeVisible();
  });

  test("the day's answers used up: says so", async ({ page }) => {
    await mockAsk(page, { body: { status: "busy", related: [] } });
    await page.goto("/page/ask/");
    await ask(page, "Anything?");

    await expect(page.locator("[data-pochi-ask-result]")).toContainText(
      "No more answers today",
    );
  });

  for (const [status, message] of [
    [429, "Too many questions"],
    [403, "check that you are not a robot failed"],
    [502, "could not be answered just now"],
  ]) {
    test.describe(`HTTP ${status}`, () => {
      // The browser reports the mocked error response as a failed load
      test.use({
        allowedConsoleErrors: [
          /^Failed to load resource: the server responded with a status of \d{3}/,
        ],
      });

      test("tells the reader what to do", async ({ page }) => {
        await mockAsk(page, { status, body: { status: "error" } });
        await page.goto("/page/ask/");
        await ask(page, "Anything?");

        await expect(page.getByRole("status")).toContainText(message);
        await expect(page.locator("[data-pochi-ask-result]")).toBeHidden();
        // The question is still there, to be sent again
        await expect(
          page.getByRole("textbox", { name: /Question/ }),
        ).toHaveValue("Anything?");
        await expect(
          page.getByRole("button", { name: "Ask", exact: true }),
        ).toBeEnabled();
      });
    });
  }

  test("sends the page's language", async ({ page }) => {
    const sent = await mockAsk(page, { body: ANSWERED });
    await page.goto("/ja/page/ask/");
    await page.getByRole("textbox", { name: /質問/ }).fill("作り方は？");
    await page.getByRole("button", { name: "質問する" }).click();

    await expect(page.locator(".ask-answer")).toBeVisible();
    expect(sent[0].lang).toBe("ja");
  });

  // PJAX swaps the page in without running its scripts: ask.js is in the
  // theme bundle and binds again on pochi:afterSwap.
  test("works after a PJAX navigation to the page", async ({ page }) => {
    await mockAsk(page, { body: ANSWERED });
    await page.goto("/page/about/");
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.href = "/page/ask/";
      a.id = "to-ask";
      a.textContent = "Ask";
      document.querySelector(".main-content").prepend(a);
    });
    await page.click("#to-ask");
    await expect(page.locator("h1")).toHaveText("Ask");
    await expect(page.locator("[data-pochi-ask-count]")).toHaveText(
      "200 characters left",
    );
    await ask(page, "How is the site built?");
    await expect(page.locator(".ask-answer")).toBeVisible();
  });
});

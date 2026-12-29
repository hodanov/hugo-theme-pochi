// Ask (molecules/ask.html): sends the reader's question to
// params.ask.endpoint and shows the answer with the posts it rests on. The
// API is in README "Ask". The answer's text is put in as text, never as
// HTML, and every link comes from the response's sources, never from the
// answer. A Cloudflare Turnstile check is added when the page has a site key.
(function () {
  "use strict";

  const TURNSTILE_SRC =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  // Characters from which a question is set smaller
  const LONG = 60;
  let turnstileLoading = null;

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (turnstileLoading) return turnstileLoading;
    turnstileLoading = new Promise(function (resolve, reject) {
      const s = document.createElement("script");
      s.src = TURNSTILE_SRC;
      s.async = true;
      s.onload = function () {
        resolve(window.turnstile);
      };
      s.onerror = function () {
        turnstileLoading = null;
        reject(new Error("turnstile"));
      };
      document.head.appendChild(s);
    });
    return turnstileLoading;
  }

  // Characters as readers count them, not UTF-16 units
  function chars(s) {
    return Array.from(s.trim()).length;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      if (c === null) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function formatDate(iso, lang) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString(lang, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  // The answer's paragraphs, with each [n] linked to source n. It is kept
  // on one line with the character before it (.ask-cite), so no line starts
  // with a number.
  function answerParagraphs(text, known) {
    return text.split(/\n{2,}/).map(function (para) {
      const p = el("p");
      para.split(/(\[\d+\])/).forEach(function (part) {
        const m = /^\[(\d+)\]$/.exec(part);
        if (m && known[m[1]]) {
          let cite = p.lastChild;
          if (!cite || cite.nodeType !== Node.ELEMENT_NODE) {
            const before = /\S?\s*$/u.exec(cite ? cite.data : "")[0];
            if (before) cite.data = cite.data.slice(0, -before.length);
            cite = p.appendChild(el("span", { class: "ask-cite" }, [before]));
          }
          // Read and copied as [n], seen as n
          const bracket = function (c) {
            return el("span", { class: "ask-bracket" }, [c]);
          };
          cite.appendChild(
            el("a", { href: "#ask-source-" + m[1], "aria-label": part }, [
              bracket("["),
              m[1],
              bracket("]"),
            ]),
          );
        } else if (part) {
          p.appendChild(document.createTextNode(part));
        }
      });
      return p;
    });
  }

  // The posts, each one link: its number (for the answer's [n]), title, and
  // what it is (a post, a short or a page, when the API says), the heading
  // it was found under and its date
  function postList(items, lang, numbered, t) {
    const list = el(numbered ? "ol" : "ul", { class: "ask-posts" });
    items.forEach(function (s) {
      const attrs = numbered
        ? { id: "ask-source-" + s.n, value: String(s.n) }
        : {};
      const kind = ["post", "short", "page"].includes(s.kind) ? t(s.kind) : "";
      const meta = [kind, s.section, formatDate(s.publishDate, lang)]
        .filter(Boolean)
        .join(" · ");
      list.appendChild(
        el("li", attrs, [
          el("a", { class: "ask-post", href: s.url }, [
            numbered
              ? el("span", { class: "ask-post-n", "aria-hidden": "true" }, [
                  String(s.n),
                ])
              : null,
            el("span", { class: "ask-post-body" }, [
              el("span", { class: "ask-post-title" }, [s.title]),
              meta ? el("span", { class: "ask-post-meta" }, [meta]) : null,
            ]),
          ]),
        ]),
      );
    });
    return list;
  }

  function bind(root) {
    if (root.dataset.pochiAskBound) return;
    root.dataset.pochiAskBound = "1";
    const form = root.querySelector("[data-pochi-ask-form]");
    if (!form) return;

    const t = function (key) {
      return root.getAttribute("data-i18n-" + key) || "";
    };
    const lang = root.dataset.lang || document.documentElement.lang || "en";
    const max = Number(root.dataset.max) || 200;
    const siteKey = root.dataset.sitekey || "";
    const question = form.querySelector("[data-pochi-ask-question]");
    const count = form.querySelector("[data-pochi-ask-count]");
    const check = form.querySelector("[data-pochi-ask-check]");
    const button = form.querySelector("button[type=submit]");
    const again = form.querySelector("[data-pochi-ask-again]");
    const status = root.querySelector("[data-pochi-ask-status]");
    const output = root.querySelector("[data-pochi-ask-output]");
    const autosize = !window.CSS?.supports?.("field-sizing", "content");
    const result = root.querySelector("[data-pochi-ask-result]");
    let token = "";
    let widget = null; // the Turnstile check for the next question
    let starting = false; // its script is loading
    let busy = false; // a question is on its way
    let waiting = false; // sent before the Turnstile token came

    // The field is as tall as the question (field-sizing in ask.css)
    function fit() {
      if (!autosize) return;
      question.style.blockSize = "auto";
      question.style.blockSize = question.scrollHeight + "px";
    }
    if (autosize) window.addEventListener("resize", fit);

    // "idle", "waiting", "answered" or "empty" (molecules/ask.html)
    function setState(state) {
      root.dataset.state = state;
      again.hidden = state !== "answered" && state !== "empty";
      fit();
    }

    // The question and what comes below it, into view at once: the page has
    // just changed its layout, so there is no way to follow. A question that
    // takes half the screen gives way to its answer.
    function toTop() {
      const tall = root.firstElementChild.offsetHeight > innerHeight / 2;
      const state = root.dataset.state;
      if (state === "idle" || !tall)
        window.scrollTo({ top: 0, behavior: "instant" });
      else output.scrollIntoView({ behavior: "instant", block: "start" });
    }

    function overBy(n) {
      return t("too-long")
        .replace("{n}", String(n))
        .replace("{max}", String(max));
    }

    function updateCount() {
      const length = chars(question.value);
      const left = max - length;
      question.toggleAttribute("data-long", length > LONG);
      // Edited, the field no longer heads the answer below: its own does
      const asked = result.querySelector(".ask-asked");
      if (asked) {
        asked.classList.toggle(
          "u-visually-hidden",
          question.value.trim() === asked.textContent,
        );
      }
      fit();
      if (left < 0) {
        count.textContent = overBy(-left);
        count.setAttribute("data-over", "");
      } else {
        count.textContent = t("remaining").replace("{n}", String(left));
        count.removeAttribute("data-over");
      }
    }
    question.addEventListener("input", updateCount);
    updateCount();

    // A check is good for one question. The first is made with the page, a
    // later one when the reader turns to the question again: made right after
    // an answer, its box could show over what is being read.
    function startCheck() {
      if (!siteKey || !check || starting || widget !== null) return;
      starting = true;
      loadTurnstile()
        .then(function (ts) {
          starting = false;
          if (!check.isConnected) return; // left the page meanwhile
          widget = ts.render(check, {
            sitekey: siteKey,
            theme: "dark", // as the desk, in light mode too
            // The box shows only when the reader must be asked something
            appearance: "interaction-only",
            language: lang,
            callback: function (tok) {
              token = tok;
              if (waiting) {
                waiting = false;
                form.requestSubmit();
              }
            },
            "expired-callback": function () {
              token = "";
            },
            "error-callback": function () {
              token = "";
            },
          });
        })
        .catch(function () {
          starting = false;
          status.textContent = t("error");
        });
    }
    startCheck();
    question.addEventListener("focus", startCheck);

    // The token is sent: the box goes, and what it said with it
    function endCheck() {
      token = "";
      if (widget === null) return;
      window.turnstile.remove(widget);
      widget = null;
    }

    // While waiting: what is going on and a placeholder where the answer will
    // be, below the question. The status (read out) is hidden from the eye
    // meanwhile: its words are shown in that place instead. The textarea
    // gives up focus, which closes the keyboard on a phone.
    function showPending() {
      const lines = [0, 1, 2].map(function () {
        return el("span", { class: "ask-skeleton-line" });
      });
      result.replaceChildren(
        el(
          "div",
          { class: "ask-skeleton", "aria-hidden": "true" },
          [el("p", { class: "ask-pending" }, [t("loading")])].concat(lines),
        ),
      );
      result.hidden = false;
      status.classList.add("u-visually-hidden");
      question.blur();
      setState("waiting");
      toTop();
    }

    // The result replaces the last one. The question in the field heads it;
    // its own heading, the same words, is for screen readers until the field
    // is edited (updateCount). Focus moves there, as a page change moves it
    // to the h1.
    function show(state, asked, nodes) {
      const h = el(
        "h2",
        { class: "ask-asked u-visually-hidden", tabindex: "-1" },
        [asked],
      );
      result.replaceChildren.apply(result, [h].concat(nodes));
      result.hidden = false;
      status.textContent = "";
      status.classList.remove("u-visually-hidden");
      setState(state);
      updateCount();
      h.focus({ preventScroll: true });
    }

    function showResult(asked, body) {
      if (body.status === "answered") {
        const known = {};
        body.sources.forEach(function (s) {
          known[String(s.n)] = true;
        });
        show("answered", asked, [
          el("div", {}, [
            el(
              "div",
              { class: "ask-answer" },
              answerParagraphs(body.answer, known),
            ),
            el("p", { class: "ask-caution" }, [t("caution")]),
          ]),
          el("div", { class: "ask-sources" }, [
            el("h3", {}, [t("sources")]),
            postList(body.sources, lang, true, t),
          ]),
        ]);
        return;
      }
      const nodes = [
        el("p", { class: "ask-message" }, [
          t(body.status === "busy" ? "busy" : "not-found"),
        ]),
      ];
      if (body.related && body.related.length) {
        nodes.push(
          el("div", { class: "ask-related" }, [
            el("h3", {}, [t("related")]),
            postList(body.related, lang, false, t),
          ]),
        );
      }
      show("empty", asked, nodes);
    }

    function clearResult() {
      result.hidden = true;
      result.replaceChildren();
      setState("idle");
      toTop();
    }

    // The source an [n] stands for is pointed out while the pointer or focus
    // is on it
    function pointOut(e) {
      const a = e.target.closest?.(".ask-cite a");
      const id = a ? a.getAttribute("href").slice(1) : "";
      result.querySelectorAll(".ask-posts li").forEach(function (li) {
        li.toggleAttribute("data-active", !!id && li.id === id);
      });
    }
    result.addEventListener("pointerover", pointOut);
    result.addEventListener("pointerleave", pointOut);
    result.addEventListener("focusin", pointOut);
    result.addEventListener("focusout", pointOut);

    // Followed, it moves focus to the source. One in view already (beside
    // the answer) needs no scrolling; main.js scrolls to the others.
    result.addEventListener("click", function (e) {
      const a = e.target.closest(".ask-cite a");
      const li = a && document.getElementById(a.getAttribute("href").slice(1));
      if (!li) return;
      const box = li.getBoundingClientRect();
      const top = parseFloat(
        getComputedStyle(document.documentElement).scrollPaddingTop,
      );
      if (box.top < (top || 0) || box.bottom > innerHeight) return;
      e.preventDefault();
      e.stopPropagation();
      li.tabIndex = -1;
      li.focus({ preventScroll: true });
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return; // Ctrl+Enter or an example while one is on its way
      const q = question.value.trim();
      if (!q) {
        status.textContent = t("empty");
        question.focus();
        return;
      }
      if (chars(q) > max) {
        status.textContent = overBy(chars(q) - max);
        question.focus();
        return;
      }
      if (siteKey && !token) {
        // Sent as soon as the token comes (the callback above)
        waiting = true;
        status.textContent = t("wait-check");
        startCheck();
        return;
      }
      const payload = { question: q, lang: lang };
      if (siteKey) payload.token = token;
      endCheck();
      busy = true;
      button.disabled = true;
      root.setAttribute("aria-busy", "true");
      status.textContent = t("loading");
      showPending();
      fetch(root.dataset.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function (res) {
          if (res.status === 429) throw new Error("rate-limited");
          if (res.status === 403) throw new Error("human-failed");
          if (!res.ok) throw new Error("error");
          return res.json();
        })
        .then(function (body) {
          showResult(q, body);
        })
        .catch(function (err) {
          clearResult();
          startCheck(); // the question is likely to be sent again
          status.classList.remove("u-visually-hidden");
          const key = err && err.message;
          status.textContent = t(
            key === "rate-limited" || key === "human-failed" ? key : "error",
          );
        })
        .finally(function () {
          busy = false;
          button.disabled = false;
          root.removeAttribute("aria-busy");
        });
    });

    // Ctrl+Enter (Cmd+Enter on a Mac) sends; Enter alone is a new line
    question.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
    });

    // Another question: back to the empty field and the examples
    again.addEventListener("click", function () {
      question.value = "";
      status.textContent = "";
      clearResult();
      updateCount();
      question.focus({ preventScroll: true });
    });

    // An example question is asked as it is, and left in the field
    root.querySelectorAll("[data-pochi-ask-example]").forEach(function (b) {
      b.addEventListener("click", function () {
        question.value = b.textContent.trim();
        updateCount();
        form.requestSubmit();
      });
    });
  }

  function boot() {
    document.querySelectorAll("[data-pochi-ask]").forEach(bind);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
  document.addEventListener("pochi:afterSwap", boot);
})();

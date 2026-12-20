// Ask (molecules/ask.html): sends the reader's question to
// params.ask.endpoint and shows the answer with the posts it rests on. The
// API is in README "Ask". The answer's text is put in as text, never as
// HTML, and every link comes from the response's sources, never from the
// answer. A Cloudflare Turnstile check is added when the page has a site key.
(function () {
  "use strict";

  const TURNSTILE_SRC =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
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

  // The answer's paragraphs, with each [n] linked to source n below
  function answerParagraphs(text, known) {
    return text.split(/\n{2,}/).map(function (para) {
      const p = el("p");
      para.split(/(\[\d+\])/).forEach(function (part) {
        const m = /^\[(\d+)\]$/.exec(part);
        if (m && known[m[1]]) {
          p.appendChild(el("a", { href: "#ask-source-" + m[1] }, [part]));
        } else if (part) {
          p.appendChild(document.createTextNode(part));
        }
      });
      return p;
    });
  }

  // The posts as cards, each one link: its number (for the answer's [n]),
  // title, and the heading it was found under and its date
  function postList(items, lang, numbered) {
    const list = el(numbered ? "ol" : "ul", { class: "ask-posts" });
    items.forEach(function (s) {
      const attrs = numbered
        ? { id: "ask-source-" + s.n, value: String(s.n) }
        : {};
      const meta = [s.section, formatDate(s.publishDate, lang)]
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
    const status = root.querySelector("[data-pochi-ask-status]");
    const output = root.querySelector("[data-pochi-ask-output]");
    const result = root.querySelector("[data-pochi-ask-result]");
    let token = "";
    let widget = null;
    let busy = false; // a question is on its way
    let waiting = false; // sent before the Turnstile token came

    function overBy(n) {
      return t("too-long")
        .replace("{n}", String(n))
        .replace("{max}", String(max));
    }

    function updateCount() {
      const left = max - chars(question.value);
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

    if (siteKey && check) {
      loadTurnstile()
        .then(function (ts) {
          if (!check.isConnected) return; // left the page meanwhile
          widget = ts.render(check, {
            sitekey: siteKey,
            size: "flexible",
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
          status.textContent = t("error");
        });
    }

    function resetCheck() {
      token = "";
      if (window.turnstile && widget !== null) window.turnstile.reset(widget);
    }

    // While waiting: the question, what is going on and a placeholder where
    // the answer will be, and that place brought to the top of the screen.
    // The status (read out) is hidden from the eye meanwhile: its words are
    // shown under the question instead. The textarea gives up focus, which
    // closes the keyboard on a phone.
    function showPending(asked) {
      const lines = [0, 1, 2].map(function () {
        return el("span", { class: "ask-skeleton-line" });
      });
      result.replaceChildren(
        el("h2", { class: "ask-asked" }, [asked]),
        el(
          "div",
          { class: "ask-skeleton", "aria-hidden": "true" },
          [el("p", { class: "ask-pending" }, [t("loading")])].concat(lines),
        ),
      );
      result.hidden = false;
      status.classList.add("u-visually-hidden");
      question.blur();
      const reduceMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      output.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      });
    }

    // The result replaces the last one. It is headed by the question asked,
    // and focus moves there, as a page change moves it to the h1.
    function show(asked, nodes) {
      const h = el("h2", { class: "ask-asked", tabindex: "-1" }, [asked]);
      result.replaceChildren.apply(result, [h].concat(nodes));
      result.hidden = false;
      status.textContent = "";
      status.classList.remove("u-visually-hidden");
      h.focus();
    }

    function showResult(asked, body) {
      if (body.status === "answered") {
        const known = {};
        body.sources.forEach(function (s) {
          known[String(s.n)] = true;
        });
        show(asked, [
          el(
            "div",
            { class: "ask-answer" },
            answerParagraphs(body.answer, known),
          ),
          el("h3", {}, [t("sources")]),
          postList(body.sources, lang, true),
        ]);
        return;
      }
      const nodes = [
        el("p", {}, [t(body.status === "busy" ? "busy" : "not-found")]),
      ];
      if (body.related && body.related.length) {
        nodes.push(el("h3", {}, [t("related")]));
        nodes.push(postList(body.related, lang, false));
      }
      show(asked, nodes);
    }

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
        return;
      }
      const payload = { question: q, lang: lang };
      if (siteKey) payload.token = token;
      busy = true;
      button.disabled = true;
      root.setAttribute("aria-busy", "true");
      status.textContent = t("loading");
      showPending(q);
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
          result.hidden = true;
          result.replaceChildren();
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
          if (siteKey) resetCheck(); // a token is good for one request
        });
    });

    // Ctrl+Enter (Cmd+Enter on a Mac) sends; Enter alone is a new line
    question.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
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

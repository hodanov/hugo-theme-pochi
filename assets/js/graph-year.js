// A look back at a year (molecules/year.html), loaded on that page only: the
// year's posts light up one by one on the knowledge graph, their light runs to
// what they are about, and at the end they join into the year's own figure.
//
// The drawing of stars and gems is the graph page's "cosmos" look
// (graph-cosmos.js, before this file in the bundle): this has what that look
// needs of a map, which is less than graph.js, whose map is to be moved around
// in. With forced colors it is drawn plainly here.
//
// The canvas is only for the eyes. Everything on it is in the page's lists.
(function () {
  "use strict";

  // PJAX runs this again on each visit: keep one set of page listeners
  if (window.__pochiYear) {
    window.__pochiYear();
    return;
  }

  // How long things take, in ms. A post's title can be read before the next
  // one; shorts come in a row; a month without any is a moment of dark.
  const LEAD_IN = 300;
  const TURN = 350; // to a month that has something
  const EMPTY = 1200; // a month that has not
  const POST = 500;
  const SHORT = 200;
  const REST = 600; // after the last star…
  const JOIN = 2300; // …the figure is drawn
  const NEAR = 1400; // while the view comes closer
  const RUN = 380; // light from a star to its subjects
  const FLASH = 420; // a new star is this long at its brightest

  const SHADES = 4;
  const POST_COLORS = 6;
  const REACH = 26; // how near a tap has to be to a star, in px
  const TITLES = 3; // how many of the last ones are shown

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const forcedColors = window.matchMedia("(forced-colors: active)");
  const darkScheme = window.matchMedia("(prefers-color-scheme: dark)");
  let current = null; // the year on the page

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      if (c) node.append(c);
    });
    return node;
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function ease(p) {
    return 1 - Math.pow(1 - clamp(p, 0, 1), 3);
  }

  // When each star lights up. Returns the months (each with the time it
  // starts) and when the last star has settled.
  function schedule(stars) {
    const months = [];
    let at = LEAD_IN;
    for (let month = 1; month <= 12; month++) {
      const own = stars.filter(function (n) {
        return Number(n.date.slice(5, 7)) === month;
      });
      months.push({ month: month, start: at });
      at += own.length > 0 ? TURN : EMPTY;
      own.forEach(function (n) {
        n.born = at;
        at += n.kind === "short" ? SHORT : POST;
      });
    }
    return { months: months, end: at + REST };
  }

  // The year's figure: the shortest lines that hold its points together,
  // without the subjects that would hang at an end. No line is made up, so it
  // may fall into parts.
  function figureOf(points, lines) {
    const group = points.map(function (_, i) {
      return i;
    });
    const top = function (i) {
      return group[i] === i ? i : top(group[i]);
    };
    const lengthOf = function (line) {
      const a = points[line.from];
      const b = points[line.to];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    let figure = lines
      .slice()
      .sort(function (a, b) {
        return lengthOf(a) - lengthOf(b);
      })
      .filter(function (line) {
        const a = top(line.from);
        const b = top(line.to);
        group[a] = b;
        return a !== b;
      });
    for (;;) {
      const ends = points.map(function () {
        return 0;
      });
      figure.forEach(function (line) {
        ends[line.from]++;
        ends[line.to]++;
      });
      const loose = function (i) {
        return points[i].kind === "entity" && ends[i] === 1;
      };
      const kept = figure.filter(function (line) {
        return !loose(line.from) && !loose(line.to);
      });
      if (kept.length === figure.length) return figure;
      figure = kept;
    }
  }

  function create(root, config, cosmos) {
    const abort = new AbortController();
    const on = function (target, type, fn, options) {
      target.addEventListener(
        type,
        fn,
        Object.assign({ signal: abort.signal }, options),
      );
    };
    const find = function (name) {
      return root.querySelector("[data-pochi-year-" + name + "]");
    };
    const viewport = find("view");
    const stage = find("stage");
    const canvas = stage.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const lead = find("lead");
    const under = find("under");
    const title = lead.querySelector("h1");
    const nowText = find("now");
    const countText = find("count");
    const lit = find("lit");
    const headline = find("headline"); // may not be there
    const read = find("read");
    const player = find("play");
    const slider = find("position");
    const card = find("card");
    const status = find("status");
    const still = root.querySelector("[data-pochi-graph-still]");
    const total = countText.textContent.trim();

    let stars = []; // the year's posts, in order
    let own = []; // stars, then subjects
    let nodes = []; // all points, the old ones first
    let order = []; // the year's own, in the order they are drawn in
    let base = 0; // where the year's own begin in nodes
    let lines = [];
    let figure = [];
    let months = [];
    let end = 0; // the last star has settled
    let full = 0; // the figure is drawn
    let clock = 0;
    let playing = false;
    let last = 0; // the time of the last frame
    let frame = 0;
    let changed = true;
    let width = 0;
    let height = 0;
    let whole = { k: 1, x: 0, y: 0 }; // the view of everything…
    let close = whole; // …and that of the year
    let view = whole;
    let colors = {};
    let look = null;
    let picked = -1; // the star whose card is open, as a position in nodes
    let group = null; // the stars that stand out: { stars, name, control }
    let shown = ""; // what the words were last made for

    function t(key, values) {
      return (config.strings[key] || "").replace(
        /\{(\w+)\}/g,
        function (all, name) {
          return values && name in values ? values[name] : all;
        },
      );
    }

    const monthName = new Intl.DateTimeFormat(document.documentElement.lang, {
      month: "long",
      timeZone: "UTC",
    });

    // --- Data ---------------------------------------------------------------

    function load(data) {
      stars = data.stars;
      const plan = schedule(stars);
      months = plan.months;
      end = plan.end;
      full = end + JOIN;
      const subjects = data.subjects;
      subjects.forEach(function (n) {
        n.kind = "entity";
        n.born = Infinity;
      });
      own = stars.concat(subjects);
      lines = data.lines;
      // A subject comes with the first light that reaches it
      lines.forEach(function (line) {
        const a = own[line.from];
        const b = own[line.to];
        if (b.kind === "entity") b.born = Math.min(b.born, a.born + RUN);
      });
      const old = data.old.map(function (n) {
        return {
          x: n.x,
          y: n.y,
          kind: "topic" in n ? "post" : "entity",
          topic: n.topic || 0,
          rank: 0,
          shade: 0,
          born: -1,
          size: "topic" in n ? 1.15 : 0.8,
        };
      });
      own.forEach(function (n) {
        n.shade = SHADES;
        n.size =
          n.kind === "entity"
            ? 1.6
            : n.kind === "short"
              ? 2.5
              : 3.2 + Math.min(1.4, n.rank * 0.35);
      });
      // What the look adds is for points of some weight: every star is one
      stars.forEach(function (n) {
        n.rank = Math.max(n.rank, 1.2);
      });
      base = old.length;
      nodes = old.concat(own);
      figure = figureOf(own, lines);
      const range = function (from, count) {
        return Array.from({ length: count }, function (_, i) {
          return from + i;
        });
      };
      order = range(base + stars.length, subjects.length).concat(
        range(base, stars.length),
      );
    }

    function isBorn(n) {
      return n.born <= clock;
    }

    function bothBorn(line) {
      return isBorn(own[line.from]) && isBorn(own[line.to]);
    }

    function isComplete() {
      return clock >= end;
    }

    // How far the figure is drawn
    function joined() {
      return clamp((clock - end) / JOIN, 0, 1);
    }

    // --- Drawing ------------------------------------------------------------

    // Canvas cannot read tokens: let the browser resolve each on an element
    // inside .graph, where forced colors replace them (graph.css)
    function readColors() {
      const probe = el("span", { hidden: "" });
      probe.style.forcedColorAdjust = "none";
      root.append(probe);
      const read = function (color) {
        probe.style.color = color;
        return getComputedStyle(probe).color;
      };
      const token = function (name) {
        return read("var(--pochi-graph-" + name + ")");
      };
      colors = {
        bg: token("bg"),
        label: token("label"),
        old: token("edge"),
        star: token("post-1"),
        entity: token("entity"),
        strong: token("edge-strong"),
      };
      if (forcedColors.matches) look.hide();
      else look.recolor(read);
      probe.remove();
    }

    function wake() {
      if (!frame) frame = requestAnimationFrame(draw);
    }

    function invalidate() {
      changed = true;
      wake();
    }

    function radius(n) {
      return n.size * (width < 768 ? 1 : 1.45);
    }

    function placeOf(n) {
      return [n.x * view.k + view.x, n.y * view.k + view.y];
    }

    function stroke(g, list, line, alpha) {
      if (list.length === 0 || alpha <= 0) return;
      g.globalAlpha = alpha;
      g.beginPath();
      list.forEach(function (o) {
        g.moveTo(...placeOf(own[o.from]));
        g.lineTo(...placeOf(own[o.to]));
      });
      g.strokeStyle = colors.strong;
      g.lineWidth = line;
      g.stroke();
      g.globalAlpha = 1;
    }

    // Where the figure is being drawn, or null: the line's two ends and how
    // far along it the light is
    function tip() {
      const done = joined() * figure.length;
      const line = figure[Math.floor(done)];
      if (done === 0 || !line) return null;
      const a = placeOf(own[line.from]);
      const b = placeOf(own[line.to]);
      const p = done % 1;
      return [a, [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p]];
    }

    // What lies under the year's stars and changes seldom: the look keeps it
    // between the frames. The old points are hundreds, and do not sparkle.
    function drawUnder(g) {
      // Many stones would be louder than many far stars
      const faded = root.dataset.cosmos === "gems";
      for (let i = 0; i < base; i++) look.point(g, i, faded, 0);
      strokeLines(g);
    }

    // The lines are only those of the year. They step back for its figure.
    function strokeLines(g) {
      const done = joined();
      const quiet = group ? 0.3 : 1;
      stroke(g, lines.filter(bothBorn), 1, 0.24 * (1 - done * 0.75) * quiet);
      if (group) return;
      stroke(g, figure.slice(0, Math.floor(done * figure.length)), 1.6, 0.95);
      const now = tip();
      if (!now) return;
      g.beginPath();
      g.moveTo(...now[0]);
      g.lineTo(...now[1]);
      g.strokeStyle = colors.strong;
      g.lineWidth = 2;
      g.stroke();
    }

    // Lights: on a star that has just come, on their way to its subjects, and
    // at the end of the figure's line
    function drawPassing(g) {
      if (group || clock >= full) return;
      lines.forEach(function (line) {
        const from = own[line.from];
        const to = own[line.to];
        const p = (clock - from.born) / RUN;
        if (to.kind !== "entity" || p <= 0 || p >= 1) return;
        const a = placeOf(from);
        const b = placeOf(to);
        const e = ease(p);
        look.spark(
          g,
          from,
          a[0] + (b[0] - a[0]) * e,
          a[1] + (b[1] - a[1]) * e,
          9,
        );
      });
      stars.forEach(function (n) {
        const age = clock - n.born;
        if (age < 0 || age > FLASH * 3) return;
        look.spark(g, n, ...placeOf(n), 34 * Math.exp(-age / FLASH));
      });
      const now = tip();
      if (now) look.spark(g, stars[0], ...now[1], 14);
    }

    function isStill() {
      return (
        reducedMotion.matches || still.getAttribute("aria-pressed") === "true"
      );
    }

    // How much brighter than usual a point is: when it has just come, and
    // once the figure is there its stars shine up in turn
    function flash(i, now) {
      const n = nodes[i];
      if (i < base) return 0;
      let more = 0;
      if (clock < full) more += 0.9 * Math.exp((n.born - clock) / FLASH);
      if (n.kind !== "entity" && isComplete() && !isStill()) {
        const wave = Math.sin(now / 1400 + i * 2.4);
        more += 0.8 * Math.pow(Math.max(0, wave), 8);
      }
      return more;
    }

    // While the figure is drawn the light crosses the sky with it
    function leadLight() {
      const done = joined();
      if (!playing || done === 0 || done === 1) return null;
      return [width * (1.2 * done - 0.1), height * (0.15 + 0.45 * done)];
    }

    // With forced colors: shapes and lines in the system's colors
    function drawPlain(focus) {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = colors.old;
      nodes.slice(0, base).forEach(function (n) {
        const place = placeOf(n);
        ctx.beginPath();
        ctx.arc(place[0], place[1], radius(n), 0, Math.PI * 2);
        ctx.fill();
      });
      strokeLines(ctx);
      order.forEach(function (i) {
        const n = nodes[i];
        if (!isBorn(n) || (focus && !focus.has(i))) return;
        const place = placeOf(n);
        const r = radius(n) * 1.2;
        ctx.beginPath();
        if (n.kind === "entity") {
          ctx.moveTo(place[0], place[1] - r * 1.4);
          ctx.lineTo(place[0] + r * 1.4, place[1]);
          ctx.lineTo(place[0], place[1] + r * 1.4);
          ctx.lineTo(place[0] - r * 1.4, place[1]);
          ctx.closePath();
        } else {
          ctx.arc(place[0], place[1], r, 0, Math.PI * 2);
        }
        ctx.fillStyle = n.kind === "entity" ? colors.entity : colors.star;
        ctx.fill();
        if (i !== picked) return;
        ctx.beginPath();
        ctx.arc(place[0], place[1], r + 6, 0, Math.PI * 2);
        ctx.strokeStyle = colors.strong;
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }

    function draw(now) {
      frame = 0;
      if (playing) {
        // A page in the background does not run ahead
        const before = own.filter(isBorn).length;
        clock = Math.min(full, clock + Math.min(now - last, 100));
        // The lines are drawn again only when there is something new to them
        if (clock > end || own.filter(isBorn).length > before) changed = true;
        if (clock === full) {
          playing = false;
          status.textContent = [t("figure"), headline && headline.textContent]
            .filter(Boolean)
            .join(" ");
        }
        showWords();
      }
      last = now;
      const near = ease((clock - end) / NEAR);
      view = {
        k: whole.k + (close.k - whole.k) * near,
        x: whole.x + (close.x - whole.x) * near,
        y: whole.y + (close.y - whole.y) * near,
      };
      const dpr = canvas.width / Math.max(1, width);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dirty = changed;
      changed = false;
      let more = false;
      const focus = group && group.stars;
      if (forcedColors.matches) drawPlain(focus);
      else more = look.draw(ctx, focus, now, dirty);
      if (more || playing) wake();
    }

    // --- The view -----------------------------------------------------------

    // The view that has all of these points in this much room, as [left, top,
    // right, bottom]
    function viewOf(list, room) {
      const span = function (axis) {
        const values = list.map(function (n) {
          return n[axis];
        });
        return [Math.min(...values), Math.max(...values)];
      };
      const [x0, x1] = span("x");
      const [y0, y1] = span("y");
      const k = Math.min(
        (room[2] - room[0]) / Math.max(1, x1 - x0),
        (room[3] - room[1]) / Math.max(1, y1 - y0),
        3,
      );
      return {
        k: k,
        x: (room[0] + room[2]) / 2 - ((x0 + x1) / 2) * k,
        y: (room[1] + room[3]) / 2 - ((y0 + y1) / 2) * k,
      };
    }

    function resize() {
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (!width || !height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      // Between the title and the controls, which are as high as they get
      const top = lead.getBoundingClientRect().height + 32;
      const bottom = height - Math.min(220, height * 0.32);
      whole = viewOf(nodes, [16, top, width - 16, bottom]);
      close = viewOf(stars, [36, top + 20, width - 36, bottom - 16]);
      invalidate();
    }

    // --- The words over the map ---------------------------------------------

    function starsLit() {
      return stars.filter(isBorn).length;
    }

    function nameOf(n) {
      return el("span", n.lang ? { lang: n.lang } : {}, [n.label]);
    }

    function kindOf(n) {
      return t("kind_" + n.kind);
    }

    function showWords() {
      const count = starsLit();
      const begun = clock > 0;
      const complete = isComplete();
      const month = months.reduce(function (now, o) {
        return o.start <= clock ? o.month : now;
      }, 0);
      const key = [
        count,
        month,
        begun,
        complete,
        playing,
        clock >= full,
      ].join();
      if (key === shown) return;
      shown = key;
      let now = title.textContent;
      if (complete) now = t("figure");
      else if (month)
        now = monthName.format(new Date(Date.UTC(2000, month - 1)));
      nowText.textContent = now;
      nowText.hidden = !begun;
      // The title gives its place to the month, but stays the page's heading
      title.classList.toggle("u-visually-hidden", begun);
      countText.textContent =
        begun && !complete ? t("count", { count: written(count) }) : total;
      lit.hidden = !begun || complete;
      lit.replaceChildren(
        ...stars
          .slice(Math.max(0, count - TITLES), count)
          .reverse()
          .map(function (n) {
            return el("li", {}, [el("small", {}, [kindOf(n)]), nameOf(n)]);
          }),
      );
      if (headline) headline.hidden = !complete;
      read.hidden = begun && !complete;
      const position = complete ? stars.length + 1 : count;
      slider.value = String(position);
      slider.style.setProperty(
        "--graph-played",
        (position / (stars.length + 1)) * 100 + "%",
      );
      slider.setAttribute(
        "aria-valuetext",
        now + " · " + countText.textContent,
      );
      player.textContent = playing
        ? t("pause")
        : clock >= full
          ? t("again")
          : begun
            ? t("resume")
            : t("play");
    }

    // A thread of shorts is one star
    function written(count) {
      return stars.slice(0, count).reduce(function (sum, n) {
        return sum + 1 + (n.more || 0);
      }, 0);
    }

    // --- What the reader does -----------------------------------------------

    function setClock(ms) {
      playing = false;
      clock = ms;
      showWords();
      invalidate();
    }

    function closeCard() {
      picked = -1;
      const inside = card.contains(document.activeElement);
      card.hidden = true;
      card.replaceChildren();
      if (inside) player.focus();
      invalidate();
    }

    function leaveGroup() {
      if (!group) return;
      group.control.setAttribute("aria-pressed", "false");
      group = null;
      countText.textContent = total;
      status.textContent = "";
      shown = "";
    }

    function openCard(i) {
      setClock(clock);
      picked = i;
      const n = nodes[i];
      const shut = el("button", { type: "button", class: "btn btn-action" }, [
        t("close"),
      ]);
      shut.addEventListener("click", closeCard);
      card.replaceChildren(
        el("p", { class: "graph-meta" }, [
          el("span", {}, [kindOf(n)]),
          el("time", { datetime: n.date }, [n.date]),
        ]),
        el("p", { class: "year-card-title" }, [nameOf(n)]),
        el("p", { class: "graph-actions" }, [
          el(
            "a",
            Object.assign(
              { class: "btn btn-action", href: n.url },
              n.lang && { hreflang: n.lang },
            ),
            [n.lang ? t("open_in") : t("open")],
          ),
          shut,
        ]),
      );
      card.hidden = false;
      invalidate();
    }

    // Only these stars, in the finished figure's sky; the same button again
    // brings the others back
    function showGroup(control, name, members) {
      const again = group && group.control === control;
      closeCard();
      leaveGroup();
      setClock(full);
      if (!again) {
        group = { control: control, name: name, stars: new Set(members) };
        control.setAttribute("aria-pressed", "true");
        countText.textContent = name;
        status.textContent = name + " · " + members.length;
        viewport.scrollIntoView({ block: "start" });
      }
      invalidate();
    }

    // The stars whose posts these links open, as positions in nodes
    function starsOf(links) {
      const paths = new Set(
        links.map(function (a) {
          return new URL(a.href, location.href).pathname;
        }),
      );
      return positions(function (n) {
        return paths.has(new URL(n.url, location.href).pathname);
      });
    }

    function positions(test) {
      return stars.reduce(function (found, n, i) {
        return test(n) ? found.concat(base + i) : found;
      }, []);
    }

    // Each part of the page's text that links to posts of the year gets a
    // button that shows them on the map
    function bindText() {
      const text = find("text");
      const parts = [];
      Array.from(text.children).forEach(function (child) {
        const heading = child.matches("h2, h3, h4")
          ? child
          : child.querySelector(":scope > :is(h2, h3, h4)");
        if (heading) parts.push({ heading: heading, last: child, links: [] });
        const part = parts[parts.length - 1];
        if (heading || !part) return;
        part.last = child;
        part.links.push(...child.querySelectorAll("a[href]"));
        if (child.matches("a[href]")) part.links.push(child);
      });
      parts.forEach(function (part) {
        const members = starsOf(part.links);
        if (members.length === 0) return;
        const name = part.heading.textContent.trim();
        const control = el(
          "button",
          {
            type: "button",
            class: "graph-link",
            "aria-label": t("show") + ": " + name,
            "aria-pressed": "false",
          },
          [t("show")],
        );
        on(control, "click", function () {
          showGroup(control, name, members);
        });
        part.last.after(el("p", { class: "year-stars" }, [control]));
      });
      root
        .querySelectorAll("[data-pochi-year-topic]")
        .forEach(function (control) {
          const id = Number(control.dataset.pochiYearTopic);
          const members = positions(function (n) {
            return n.topic === id;
          });
          const name = control
            .closest("li")
            .querySelector(".year-topic").textContent;
          control.hidden = false;
          on(control, "click", function () {
            showGroup(control, name, members);
          });
        });
    }

    function bind() {
      on(player, "click", function () {
        closeCard();
        leaveGroup();
        if (playing) {
          setClock(clock);
          return;
        }
        if (clock >= full) clock = 0;
        status.textContent = "";
        playing = true;
        last = performance.now();
        showWords();
        invalidate();
      });
      on(slider, "input", function () {
        closeCard();
        leaveGroup();
        const at = Number(slider.value);
        if (at === 0) setClock(0);
        else if (at > stars.length) setClock(full);
        // Its light is there, and the next star is not yet
        else setClock(stars[at - 1].born + SHORT - 1);
      });
      // A click, not a pointer event: a finger that scrolls the page gives none
      on(canvas, "click", function (e) {
        const box = canvas.getBoundingClientRect();
        let best = -1;
        let nearest = REACH;
        stars.forEach(function (n, i) {
          if (!isBorn(n) || (group && !group.stars.has(base + i))) return;
          const place = placeOf(n);
          const away = Math.hypot(
            place[0] - (e.clientX - box.left),
            place[1] - (e.clientY - box.top),
          );
          if (away < nearest) {
            nearest = away;
            best = base + i;
          }
        });
        if (best < 0) closeCard();
        else openCard(best);
      });
      on(document, "keydown", function (e) {
        if (e.key === "Escape" && !e.isComposing && !card.hidden) closeCard();
      });
      // The theme and forced colors change what the tokens mean
      const recolor = function () {
        readColors();
        invalidate();
      };
      const classes = new MutationObserver(recolor);
      classes.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
      on(forcedColors, "change", recolor);
      on(darkScheme, "change", recolor);
      on(reducedMotion, "change", function () {
        if (reducedMotion.matches) setClock(full);
      });
      const size = new ResizeObserver(resize);
      size.observe(stage);
      abort.signal.addEventListener("abort", function () {
        classes.disconnect();
        size.disconnect();
        cancelAnimationFrame(frame);
      });
    }

    const nothing = function () {};

    // What the look has to draw with (graph.js has the same for its map)
    const map = {
      root: root,
      stage: stage,
      canvas: canvas,
      signal: abort.signal,
      reducedMotion: reducedMotion,
      SHADES: SHADES,
      POST_COLORS: POST_COLORS,
      el: el,
      clamp: clamp,
      on: on,
      wake: wake,
      edges: [],
      topics: [], // their figures and clouds are not the year's
      state: { node: -1, topic: -1, way: null },
      hoverTopic: -1,
      isBorn: isBorn,
      isDrawn: nothing,
      isBusy: function () {
        return playing;
      },
      isMarked: function (i) {
        return i === picked;
      },
      radius: radius,
      flash: flash,
      lead: leadLight,
      strokeEdges: nothing,
      strokeAll: nothing,
      strokeFocus: drawUnder,
      drawFlow: nothing,
      drawPassing: drawPassing,
      drawLabels: nothing,
      get nodes() {
        return nodes;
      },
      get byRank() {
        return order;
      },
      get colors() {
        return colors;
      },
      get view() {
        return view;
      },
      get fitScale() {
        return whole.k;
      },
      get width() {
        return width;
      },
      get height() {
        return height;
      },
    };

    fetch(config.url, { signal: abort.signal })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        load(data);
        look = cosmos(map);
        readColors();
        // With reduced motion the year is there from the start
        if (reducedMotion.matches) clock = full;
        showWords();
        resize();
        look.load();
        bindText();
        bind();
        look.bind();
        player.disabled = false;
        slider.disabled = false;
        root.dataset.ready = "true";
      })
      .catch(function (err) {
        if (abort.signal.aborted) return;
        console.warn("year:", err);
        card.replaceChildren(el("p", {}, [t("failed")]));
        card.hidden = false;
      });

    return {
      root: root,
      destroy: function () {
        abort.abort();
      },
    };
  }

  function init() {
    const root = document.querySelector("[data-pochi-year]");
    if (current && current.root !== root) {
      current.destroy();
      current = null;
    }
    if (!root || current) return;
    const config = root.querySelector("[data-pochi-year-config]");
    current = create(
      root,
      JSON.parse(config.textContent),
      window.__pochiGraphLooks.cosmos,
    );
  }

  window.__pochiYear = init;
  document.addEventListener("pochi:afterSwap", init);
  // Loaded with defer: the page is there
  init();
})();

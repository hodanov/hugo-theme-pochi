// The knowledge graph's map (molecules/graph.html), loaded on that page only.
// The points come with their places (the site computes them), so nothing is
// simulated here: this draws them on a canvas, moves the view, and shows what
// a point connects to in the panel over it. The canvas is only for the eyes;
// everything it does can be done with the buttons, the slider and the panel,
// and the text of the graph is in the page's list.
//
// How the map is drawn is up to the site (params.graph.look). This file has
// the plain look, "cyber"; another one is a file of its own, put before this
// one (graph-cosmos.js), that fills window.__pochiGraphLooks. With forced
// colors the plain one is used.
(function () {
  "use strict";

  // PJAX runs this again on each visit: keep one set of page listeners
  if (window.__pochiGraph) {
    window.__pochiGraph();
    return;
  }

  const POST_COLORS = 6; // --pochi-graph-post-1 … -6
  const MAX_ZOOM = 6; // screen pixels per unit of the map
  const BRIDGES = 8; // how many posts are marked as bridges
  const SHADES = 4; // steps of color from a topic left alone to a current one
  const MIN_ROOM = 480; // the least width for the map beside the head
  const FLOW_MS = 3000; // the way's moving dashes stop by themselves
  const OPENING_MS = 2600; // the years go by when the page opens…
  const PLAY_MS = 9000; // …and when the reader plays them
  const RUN_MS = 560; // light running from a selected point along its lines
  const COMET_MS = 950; // the flight to a point picked by chance
  const LANDING_MS = 700;

  // What a step along a line costs when looking for a way: the surer the
  // line, the cheaper. Every step costs something, so short ways win.
  const COST = {
    links: 1,
    continues: 1,
    revisits: 1,
    about: 1,
    broader: 1.2,
    mentions: 1.5,
    similar: 3,
  };
  // The order the panel lists connections in
  const TYPES = [
    "revisits",
    "continues",
    "links",
    "about",
    "mentions",
    "broader",
    "similar",
  ];

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const forcedColors = window.matchMedia("(forced-colors: active)");
  const darkScheme = window.matchMedia("(prefers-color-scheme: dark)");
  const phone = window.matchMedia("(width < 768px)");
  let current = null; // the graph on the page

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

  // For text in a point's own words: they may be of another language than the
  // page (a post that is not translated)
  function langOf(n) {
    return n.lang ? { lang: n.lang } : {};
  }

  function button(text, onClick, attrs) {
    const b = el("button", Object.assign({ type: "button" }, attrs), [text]);
    b.addEventListener("click", onClick);
    return b;
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function create(root, config, other) {
    const abort = new AbortController();
    const on = function (target, type, fn, options) {
      target.addEventListener(
        type,
        fn,
        Object.assign({ signal: abort.signal }, options),
      );
    };
    const find = function (name) {
      return root.querySelector("[data-pochi-graph-" + name + "]");
    };
    const stage = find("stage");
    const canvas = stage.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const panel = find("panel");
    const head = find("head");
    const under = find("under");
    const status = find("status");
    const similar = find("similar");
    const surprise = find("surprise");
    const slider = find("years");
    const player = find("play");
    const clockText = find("clock");

    // Too many lines for a phone's map: there they start left out
    if (phone.matches) similar.checked = false;

    let nodes = [];
    let edges = [];
    let topics = [];
    let links = []; // for each node, [{ to, type, dir, edge }]
    let byRank = [];
    let colors = {};
    let width = 0;
    let height = 0;
    let fitScale = 1;
    let moved = false; // the reader moved the view: resizing keeps it
    let view = { k: 1, x: 0, y: 0 }; // screen = map * k + (x, y)
    let frame = 0;
    let changed = true; // since the last frame, other than by time passing
    let animation = null;
    let flowUntil = 0;
    let hover = -1;
    let covers = []; // what lies over the canvas, as [left, top, right, bottom]
    // One of: nothing, a node, a topic, or a way between two nodes
    let state = { node: -1, topic: -1, way: null };
    let wayFrom = -1; // set while the reader picks where to go
    let hoverTopic = -1; // the topic the pointer is on, by a point or its name
    let nameBoxes = []; // the topics' names on the map, as [id, box]
    // The map as it was in a month, counted from year 0. The last one is now.
    let first = 0;
    let last = 0;
    let clock = 0;
    let run = null; // the years going by: { from, start, ms, opening }
    let pulse = null; // light on its way to what connects: { from, start, hit }
    let comet = null; // a flight to a point: { to, start, side }
    let look = null; // what draws the map, if not the plain look

    function t(key, values) {
      return (config.strings[key] || "").replace(
        /\{(\w+)\}/g,
        function (all, name) {
          return values && name in values ? values[name] : all;
        },
      );
    }

    function say(text) {
      status.textContent = text;
    }

    // --- Data ---------------------------------------------------------------

    function load(data) {
      topics = data.topics;
      nodes = data.nodes;
      edges = data.edges; // from and to are positions in nodes
      links = nodes.map(function () {
        return [];
      });
      edges.forEach(function (e, i) {
        links[e.from].push({ to: e.to, type: e.type, dir: "out", edge: i });
        links[e.to].push({ to: e.from, type: e.type, dir: "in", edge: i });
      });
      nodes.forEach(function (n, i) {
        n.size =
          n.kind === "entity"
            ? 2.6 + 2 * Math.sqrt(n.rank)
            : n.kind === "short"
              ? 2.4
              : 2.4 + 1.6 * Math.sqrt(n.rank);
        n.links = links[i].length;
        // Without freshness in the data everything is drawn as current
        n.shade = Math.round(("fresh" in n ? n.fresh : 1) * SHADES);
      });
      byRank = nodes
        .map(function (_, i) {
          return i;
        })
        .sort(function (a, b) {
          return nodes[b].rank - nodes[a].rank;
        });
      nodes
        .filter(function (n) {
          return n.kind !== "entity" && n.between > 0;
        })
        .sort(function (a, b) {
          return b.between - a.between;
        })
        .slice(0, BRIDGES)
        .forEach(function (n) {
          n.bridge = true;
        });
      topics.forEach(function (topic) {
        const members = nodes.filter(function (n) {
          return n.topic === topic.id;
        });
        const middle = function (axis) {
          const v = members
            .map(function (n) {
              return n[axis];
            })
            .sort(function (a, b) {
              return a - b;
            });
          return v[Math.floor(v.length / 2)] || 0;
        };
        topic.x = middle("x");
        topic.y = middle("y");
      });
      findBirths();
    }

    // The month each point came to be: a post's is its own, a subject's that
    // of the first post connected to it. What has neither was always there.
    function findBirths() {
      const monthOf = function (date) {
        return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
      };
      const earliest = function (i, known) {
        return links[i].reduce(function (month, link) {
          const n = nodes[link.to];
          return known(n) ? Math.min(month, n.born) : month;
        }, Infinity);
      };
      nodes.forEach(function (n) {
        n.born = n.date ? monthOf(n.date) : Infinity;
      });
      const dated = nodes.filter(function (n) {
        return n.date;
      });
      const months = dated.map(function (n) {
        return n.born;
      });
      first = months.length ? Math.min(...months) : 0;
      last = clock = months.length ? Math.max(...months) : 0;
      nodes.forEach(function (n, i) {
        if (n.date) return;
        n.born = earliest(i, function (o) {
          return o.date;
        });
      });
      // A broader subject that no post names: from its narrower ones
      nodes.forEach(function (n, i) {
        if (n.born < Infinity) return;
        const month = earliest(i, function (o) {
          return o.born < Infinity;
        });
        n.born = month < Infinity ? month : first;
      });
    }

    function isBorn(n) {
      return n.born <= clock;
    }

    // An edge that is there in the month the map shows
    function isDrawn(e) {
      return isBorn(nodes[e.from]) && isBorn(nodes[e.to]);
    }

    function topicOf(n) {
      return topics.find(function (topic) {
        return topic.id === n.topic;
      });
    }

    // Dijkstra. Hundreds of points: looking through them all at each step
    // is fast enough.
    function findWay(from, to) {
      const cost = nodes.map(function () {
        return Infinity;
      });
      const via = [];
      const done = new Set();
      cost[from] = 0;
      for (;;) {
        let at = -1;
        cost.forEach(function (c, i) {
          if (!done.has(i) && c < Infinity && (at < 0 || c < cost[at])) at = i;
        });
        if (at < 0) return null;
        if (at === to) break;
        done.add(at);
        links[at].forEach(function (link) {
          const c = cost[at] + (COST[link.type] || 2);
          if (c < cost[link.to]) {
            cost[link.to] = c;
            via[link.to] = { from: at, link: link };
          }
        });
      }
      const steps = [{ node: to, link: null }];
      while (steps[0].node !== from) {
        const step = via[steps[0].node];
        steps.unshift({ node: step.from, link: step.link });
      }
      return steps; // each with the link to the next one
    }

    // --- Drawing ------------------------------------------------------------

    // Canvas cannot read tokens: let the browser resolve each on an element
    // inside .graph, where forced colors replace them (graph.css)
    function readColors() {
      const probe = el("span", { hidden: "" });
      probe.style.forcedColorAdjust = "none";
      root.append(probe);
      const read = function (name) {
        probe.style.color = "var(--pochi-graph-" + name + ")";
        return getComputedStyle(probe).color;
      };
      // A point's color, from what is not written about lately to what is.
      // Forced colors have no shades.
      const shades = function (name) {
        const all = [];
        for (let i = 0; i <= SHADES; i++) {
          const own = forcedColors.matches ? 100 : (i / SHADES) * 100;
          probe.style.color =
            "color-mix(in oklab, var(--pochi-graph-" +
            name +
            ") " +
            own +
            "%, var(--pochi-graph-old))";
          all.push(getComputedStyle(probe).color);
        }
        return all;
      };
      colors = {
        bg: read("bg"),
        entity: shades("entity"),
        edge: read("edge"),
        strong: read("edge-strong"),
        way: read("path"),
        label: read("label"),
        topic: read("topic"),
        glow: read("glow"),
        font: getComputedStyle(stage).fontFamily,
        posts: [],
      };
      for (let i = 1; i <= POST_COLORS; i++) {
        colors.posts.push(shades("post-" + i));
      }
      if (look && forcedColors.matches) look.hide();
      else if (look) {
        look.recolor(function (color) {
          probe.style.color = color;
          return getComputedStyle(probe).color;
        });
      }
      probe.remove();
    }

    // The next frame, with nothing changed but the time
    function wake() {
      if (!frame) frame = requestAnimationFrame(draw);
    }

    function invalidate() {
      changed = true;
      wake();
    }

    // Points grow with the zoom, but slower than the map
    function radius(n) {
      return n.size * clamp(Math.sqrt(view.k / fitScale) * 0.62, 0.62, 2.6);
    }

    // What stands out: the point and its neighbors, a topic, or a way.
    // Null when everything does.
    function focused() {
      if (state.way) {
        return new Set(
          state.way.map(function (step) {
            return step.node;
          }),
        );
      }
      if (state.node >= 0) {
        const set = new Set([state.node]);
        links[state.node].forEach(function (link) {
          set.add(link.to);
        });
        return set;
      }
      if (state.topic >= 0) {
        const set = new Set();
        nodes.forEach(function (n, i) {
          if (n.topic === state.topic) set.add(i);
        });
        return set;
      }
      return null;
    }

    function strokeEdges(g, list, color, line, dash) {
      if (list.length === 0) return;
      g.beginPath();
      list.forEach(function (e) {
        const a = nodes[e.from];
        const b = nodes[e.to];
        g.moveTo(a.x * view.k + view.x, a.y * view.k + view.y);
        g.lineTo(b.x * view.k + view.x, b.y * view.k + view.y);
      });
      g.strokeStyle = color;
      g.lineWidth = line;
      g.setLineDash(dash || []);
      g.stroke();
      g.setLineDash([]);
    }

    function isSimilar(e) {
      return e.type === "similar";
    }

    function isSure(e) {
      return e.type !== "similar";
    }

    // The lines between similar posts are many, and can be left out here. It
    // is only about this web of all lines: what is selected keeps its own,
    // and the panel and the ways know them too.
    function strokeAll(g) {
      const visible = edges.filter(isDrawn);
      if (similar.checked) {
        strokeEdges(g, visible.filter(isSimilar), colors.edge, 1, [1, 4]);
      }
      strokeEdges(g, visible.filter(isSure), colors.edge, 1);
    }

    // The lines of what is selected
    function strokeFocus(g, focus) {
      if (state.way) {
        const way = state.way.slice(0, -1).map(function (step) {
          return edges[step.link.edge];
        });
        strokeEdges(g, way, colors.way, 2.5);
      } else if (state.node >= 0) {
        const mine = links[state.node]
          .map(function (link) {
            return edges[link.edge];
          })
          .filter(isDrawn);
        strokeEdges(g, mine.filter(isSimilar), colors.strong, 1.25, [2, 4]);
        strokeEdges(g, mine.filter(isSure), colors.strong, 1.5);
      } else if (state.topic >= 0) {
        strokeEdges(
          g,
          edges.filter(function (e) {
            return (
              focus.has(e.from) && focus.has(e.to) && isSure(e) && isDrawn(e)
            );
          }),
          colors.strong,
          1,
        );
      }
    }

    // Dashes that run along the way for a while, from start to end
    function drawFlow(g, now) {
      if (!state.way || now >= flowUntil) return;
      g.beginPath();
      state.way.forEach(function (step) {
        const n = nodes[step.node];
        g.lineTo(n.x * view.k + view.x, n.y * view.k + view.y);
      });
      g.strokeStyle = colors.bg;
      g.lineWidth = 1.5;
      g.setLineDash([4, 12]);
      g.lineDashOffset = -now / 25;
      g.stroke();
      g.setLineDash([]);
      g.lineDashOffset = 0;
    }

    function drawEdges(focus, now) {
      ctx.globalAlpha = focus ? 0.35 : 1;
      strokeAll(ctx);
      ctx.globalAlpha = 1;
      if (!focus && hoverTopic >= 0) {
        strokeEdges(
          ctx,
          edges.filter(function (e) {
            return (
              nodes[e.from].topic === hoverTopic &&
              nodes[e.to].topic === hoverTopic &&
              isSure(e) &&
              isDrawn(e)
            );
          }),
          colors.strong,
          1,
        );
      }
      strokeFocus(ctx, focus);
      drawFlow(ctx, now);
    }

    function isMarked(i) {
      return i === state.node || i === hover || i === wayFrom;
    }

    function shape(n, x, y, r) {
      ctx.beginPath();
      if (n.kind === "entity") {
        const d = r * 1.25;
        ctx.moveTo(x, y - d);
        ctx.lineTo(x + d, y);
        ctx.lineTo(x, y + d);
        ctx.lineTo(x - d, y);
        ctx.closePath();
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }

    function drawNode(i, faded) {
      const n = nodes[i];
      if (!isBorn(n)) return;
      const x = n.x * view.k + view.x;
      const y = n.y * view.k + view.y;
      const r = radius(n);
      if (x < -40 || y < -40 || x > width + 40 || y > height + 40) return;
      const own =
        n.kind === "entity"
          ? colors.entity
          : colors.posts[Math.abs(n.topic) % POST_COLORS];
      ctx.globalAlpha = faded ? 0.18 : 1;
      // What is big and current glows
      if (!faded && n.rank > 1 && n.shade > SHADES / 2) {
        shape(n, x, y, r * 2.1);
        ctx.fillStyle = colors.glow;
        ctx.fill();
      }
      shape(n, x, y, r);
      ctx.fillStyle = own[n.shade];
      ctx.fill();
      // A rim of the background keeps touching points apart
      ctx.strokeStyle = colors.bg;
      ctx.lineWidth = 1;
      ctx.stroke();
      if (isMarked(i)) {
        shape(n, x, y, r + 4);
        ctx.strokeStyle = colors.strong;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // --- What passes over the map -------------------------------------------

    function isBusy() {
      return Boolean(animation || run || pulse || comet);
    }

    function active() {
      return look && !forcedColors.matches ? look : null;
    }

    // A light at a point's place or on the way there
    function spark(g, n, x, y, size) {
      if (active()) {
        look.spark(g, n, x, y, size);
        return;
      }
      g.beginPath();
      g.arc(x, y, size * 0.3, 0, Math.PI * 2);
      g.fillStyle = colors.strong;
      g.fill();
    }

    // Light runs from the selected point to what it connects to
    function drawPulse(g, now) {
      const p = (now - pulse.start) / RUN_MS;
      if (p < 0 || p >= 1) return;
      const e = 1 - Math.pow(1 - p, 3);
      const from = nodes[pulse.from];
      pulse.hit.forEach(function (i) {
        const to = nodes[i];
        if (!isBorn(to)) return;
        spark(
          g,
          from,
          (from.x + (to.x - from.x) * e) * view.k + view.x,
          (from.y + (to.y - from.y) * e) * view.k + view.y,
          11,
        );
      });
    }

    // A flight from above to a point, and a ring where it lands. The look
    // says what it is made of: bands as [color, distance from the middle,
    // width], which part toward the tail.
    function drawComet(g, now) {
      const n = nodes[comet.to];
      const x = n.x * view.k + view.x;
      const y = n.y * view.k + view.y;
      const p = clamp((now - comet.start) / COMET_MS, 0, 1);
      if (p === 1) {
        const q = clamp((now - comet.start - COMET_MS) / LANDING_MS, 0, 1);
        g.globalAlpha = 1 - q;
        g.beginPath();
        g.arc(x, y, 10 + 46 * (1 - Math.pow(1 - q, 3)), 0, Math.PI * 2);
        g.strokeStyle = colors.strong;
        g.lineWidth = 2;
        g.stroke();
        g.globalAlpha = 1;
        return;
      }
      const dx = -comet.side * height * 0.95;
      const dy = height * 0.8;
      const long = Math.hypot(dx, dy) || 1;
      const front = p * p * (3 - 2 * p);
      const back = Math.max(0, front - 0.34);
      const parts = 14;
      const bands = active() ? look.bands() : [[colors.strong, 0, 2.4]];
      bands.forEach(function (band) {
        const at = function (share) {
          const along = back + (front - back) * share;
          const off = band[1] * (1 + 5 * (1 - share));
          return [
            x - dx * (1 - along) - (dy / long) * off,
            y - dy * (1 - along) + (dx / long) * off,
          ];
        };
        g.strokeStyle = band[0];
        g.lineWidth = band[2];
        for (let k = 0; k < parts; k++) {
          g.globalAlpha = Math.pow((k + 1) / parts, 2) * 0.9;
          g.beginPath();
          g.moveTo(...at(k / parts));
          g.lineTo(...at((k + 1) / parts));
          g.stroke();
        }
      });
      g.globalAlpha = 1;
      spark(g, n, x - dx * (1 - front), y - dy * (1 - front), 20);
    }

    function drawPassing(g, now) {
      if (pulse) drawPulse(g, now);
      if (comet) drawComet(g, now);
    }

    // How much brighter than usual a point is, because it just came to be or
    // light has just reached it
    function flash(i, now) {
      const fading = function (start, ms) {
        const p = (now - start) / ms;
        return p >= 0 && p < 1 ? 1 - p : 0;
      };
      let more = 0;
      if (clock < last) more += 0.9 * Math.exp((nodes[i].born - clock) / 3);
      if (pulse && pulse.hit.has(i)) more += fading(pulse.start + RUN_MS, 700);
      if (comet && comet.to === i) {
        more += 1.4 * fading(comet.start + COMET_MS, LANDING_MS);
      }
      return more;
    }

    function drawLabels(g, focus) {
      nameBoxes = [];
      // Room kept for what lies over the canvas
      const taken = covers.slice();
      const place = function (text, x, y, size, color, must, bold) {
        g.font = (bold ? "700 " : "") + size + "px " + colors.font;
        const w = g.measureText(text).width;
        const left = clamp(x - w / 2, 4, Math.max(4, width - w - 4));
        const box = [left - 4, y - size, left + w + 4, y + size * 0.4];
        if (!must) {
          if (x < 0 || x > width || box[1] < 0 || box[3] > height) return false;
          const hit = taken.some(function (o) {
            return (
              box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]
            );
          });
          if (hit) return false;
        }
        taken.push(box);
        g.lineJoin = "round";
        g.lineWidth = 4;
        g.strokeStyle = colors.bg;
        g.strokeText(text, left, y);
        g.fillStyle = color;
        g.fillText(text, left, y);
        return true;
      };
      const label = function (i, must) {
        const n = nodes[i];
        if (!isBorn(n)) return false;
        const chars = Array.from(n.label);
        const text =
          (must || chars.length <= 18
            ? n.label
            : chars.slice(0, 17).join("") + "…") +
          (n.bridge ? " [BRIDGE]" : "");
        return place(
          text,
          n.x * view.k + view.x,
          n.y * view.k + view.y + radius(n) + 16,
          12,
          colors.label,
          must,
        );
      };
      if (hover >= 0) label(hover, true);
      if (state.node >= 0) label(state.node, state.node !== hover);
      if (state.way) {
        state.way.forEach(function (step) {
          label(step.node, false);
        });
        return;
      }
      const zoom = view.k / fitScale;
      if (!focus && zoom < 3) {
        topics
          .filter(function (topic) {
            return (
              topic.size >= 3 &&
              nodes.filter(function (n) {
                return n.topic === topic.id && isBorn(n);
              }).length >= 3
            );
          })
          .forEach(function (topic) {
            const placed = place(
              topic.label,
              topic.x * view.k + view.x,
              topic.y * view.k + view.y,
              14,
              colors.topic,
              false,
              true,
            );
            if (placed) nameBoxes.push([topic.id, taken[taken.length - 1]]);
          });
      }
      // The nearer, the more names; the ones that matter most come first,
      // and a post's name (long) only when there is room for it
      let left = focus ? 40 : Math.round(10 * zoom * zoom);
      byRank.some(function (i) {
        if (left <= 0) return true;
        if (focus && !focus.has(i)) return false;
        if (!focus && nodes[i].kind !== "entity" && zoom < 2.5) return false;
        if (i !== state.node && i !== hover && label(i, false)) left--;
        return false;
      });
    }

    function drawPlain(focus, now) {
      ctx.clearRect(0, 0, width, height);
      drawEdges(focus, now);
      // The ones that stand out go on top of the faded ones, and the
      // bigger under the smaller
      if (focus) {
        byRank.forEach(function (i) {
          if (!focus.has(i)) drawNode(i, true);
        });
      }
      byRank.forEach(function (i) {
        if (!focus || focus.has(i)) drawNode(i, false);
      });
      drawPassing(ctx, now);
      drawLabels(ctx, focus);
    }

    function draw(now) {
      frame = 0;
      if (run) {
        const p = clamp((now - run.start) / run.ms, 0, 1);
        clock = run.from + (last - run.from) * p;
        if (p === 1) run = null;
        showClock();
        changed = true;
      }
      if (pulse && now - pulse.start > RUN_MS + 700) pulse = null;
      if (comet && now - comet.start > COMET_MS + LANDING_MS) comet = null;
      if (animation) {
        const p = clamp((now - animation.start) / animation.ms, 0, 1);
        const e = 1 - Math.pow(1 - p, 3);
        const a = animation;
        view = {
          k: a.from.k + (a.to.k - a.from.k) * e,
          x: a.from.x + (a.to.x - a.from.x) * e,
          y: a.from.y + (a.to.y - a.from.y) * e,
        };
        if (p === 1) animation = null;
      }
      const dpr = canvas.width / Math.max(1, width);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const focus = focused();
      const dirty = changed;
      changed = false;
      let more = false;
      if (active()) {
        more = look.draw(ctx, focus, now, dirty);
      } else {
        drawPlain(focus, now);
      }
      if (animation) invalidate();
      else if (more || isBusy() || (state.way && now < flowUntil)) wake();
    }

    // --- Moving the view ----------------------------------------------------

    function moveTo(next) {
      if (reducedMotion.matches) {
        animation = null;
        view = next;
      } else {
        animation = {
          from: view,
          to: next,
          start: performance.now(),
          ms: 350,
        };
      }
      invalidate();
    }

    // Where a child of .graph-view lies on the canvas
    function boxOf(cover) {
      const base = stage.getBoundingClientRect();
      const box = cover.getBoundingClientRect();
      return [
        box.left - base.left,
        box.top - base.top,
        box.right - base.left,
        box.bottom - base.top,
      ];
    }

    function findCovers() {
      covers = Array.from(root.querySelectorAll("[data-pochi-graph-cover]"))
        .concat(panel.hidden ? [] : panel)
        .map(boxOf);
    }

    // The part of the canvas that what lies over it leaves free, as [left,
    // top, right, bottom]. On a narrow screen the head and the legend are
    // not over it, and the panel is at its bottom.
    function room() {
      const free = [0, 0, width, height];
      const above = boxOf(head);
      const below = boxOf(under);
      if (!panel.hidden) {
        const box = boxOf(panel);
        if (box[0] > width / 3) free[2] = box[0];
        else free[3] = Math.max(80, box[1]);
      }
      if (above[3] > 0) {
        // Beside the head when there is room for a map, else under it
        if (free[2] - above[2] >= MIN_ROOM) free[0] = above[2];
        else free[1] = above[3];
      }
      free[3] = Math.min(free[3], below[1]);
      return free;
    }

    // The view that shows all of these points in this much room
    function viewOf(list, space) {
      const [left, top, right, bottom] = space;
      const wide = right - left;
      const high = bottom - top;
      const xs = list.map(function (n) {
        return n.x;
      });
      const ys = list.map(function (n) {
        return n.y;
      });
      // A few points far out would make a big map tiny: it may cut them off
      const edge = list.length < 100 ? 0 : 0.015;
      const span = function (values) {
        values.sort(function (a, b) {
          return a - b;
        });
        const cut = Math.floor(values.length * edge);
        return [values[cut], values[values.length - 1 - cut]];
      };
      const [x0, x1] = span(xs);
      const [y0, y1] = span(ys);
      const pad = Math.min(48, wide / 8, high / 8);
      const k = Math.min(
        (wide - pad * 2) / Math.max(1, x1 - x0),
        (high - pad * 2) / Math.max(1, y1 - y0),
        MAX_ZOOM / 2,
      );
      return {
        k: k,
        x: (left + right) / 2 - ((x0 + x1) / 2) * k,
        y: (top + bottom) / 2 - ((y0 + y1) / 2) * k,
      };
    }

    function zoomedAt(base, x, y, factor) {
      const k = clamp(base.k * factor, fitScale * 0.6, MAX_ZOOM);
      return {
        k: k,
        x: x - ((x - base.x) / base.k) * k,
        y: y - ((y - base.y) / base.k) * k,
      };
    }

    function centerOn(i, k) {
      const n = nodes[i];
      const space = room();
      moved = true;
      moveTo({
        k: k,
        x: (space[0] + space[2]) / 2 - n.x * k,
        y: (space[1] + space[3]) / 2 - n.y * k,
      });
    }

    // A point picked on the map stays where it is, unless the panel that
    // opened for it covers it
    function uncover(i) {
      const n = nodes[i];
      const x = n.x * view.k + view.x;
      const y = n.y * view.k + view.y;
      const box = boxOf(panel);
      if (
        x > box[0] - 16 &&
        x < box[2] + 16 &&
        y > box[1] - 16 &&
        y < box[3] + 16
      ) {
        centerOn(i, view.k);
      }
    }

    function fit(list) {
      moved = list !== nodes;
      // The whole map may run under the head and the legend: it is mostly in
      // the middle, and is biggest so
      moveTo(
        viewOf(
          list,
          list === nodes && panel.hidden ? [0, 0, width, height] : room(),
        ),
      );
    }

    function resize() {
      const before = { width: width, height: height };
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (!width || !height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      findCovers();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const whole = viewOf(nodes, [0, 0, width, height]);
      fitScale = whole.k;
      if (moved) {
        view.x += (width - before.width) / 2;
        view.y += (height - before.height) / 2;
      } else {
        animation = null;
        view = whole;
      }
      invalidate();
    }

    // --- The years ----------------------------------------------------------

    const monthName = new Intl.DateTimeFormat(document.documentElement.lang, {
      year: "numeric",
      month: "short",
      timeZone: "UTC",
    });

    function showClock() {
      const at = Math.floor(clock);
      const date = new Date(0);
      date.setUTCFullYear(Math.floor(at / 12), at % 12, 1);
      const text = t("clock", {
        month: monthName.format(date),
        count: nodes.filter(function (n) {
          return n.date && isBorn(n);
        }).length,
      });
      slider.value = String(at);
      slider.setAttribute("aria-valuetext", text);
      const share = (clock - first) / Math.max(1, last - first);
      slider.style.setProperty("--graph-played", share * 100 + "%");
      clockText.textContent = text;
      player.setAttribute("aria-label", t(run ? "pause" : "play"));
      player.dataset.playing = String(Boolean(run));
    }

    function setClock(month) {
      run = null;
      clock = month;
      showClock();
      invalidate();
    }

    // What is selected may not have been there yet
    function isGone(i) {
      return !isBorn(nodes[i]);
    }

    function playYears(from, ms, opening) {
      run = { from: from, start: performance.now(), ms: ms, opening: opening };
      clock = from;
      showClock();
      invalidate();
    }

    function bindYears() {
      // Without dates, or all in one month, there are no years to go through
      slider.parentElement.hidden = first === last;
      slider.min = String(first);
      slider.max = String(last);
      showClock();
      on(slider, "input", function () {
        setClock(Number(slider.value));
        const steps = state.way || [];
        if (
          (state.node >= 0 && isGone(state.node)) ||
          (wayFrom >= 0 && isGone(wayFrom)) ||
          steps.some(function (step) {
            return isGone(step.node);
          })
        ) {
          clear(false);
        }
      });
      on(player, "click", function () {
        if (run) {
          setClock(Math.floor(clock));
          return;
        }
        // Not halfway into a selection that is not there in the first years
        if (!panel.hidden) clear(false);
        fit(nodes);
        const from = clock >= last ? first : clock;
        const share = (last - from) / (last - first);
        playYears(from, PLAY_MS * share, false);
      });
      // A touch of the map ends the opening: the reader has begun
      on(stage, "pointerdown", function () {
        if (run && run.opening) setClock(last);
      });
      if (first < last && !reducedMotion.matches) {
        playYears(first, OPENING_MS, true);
      }
    }

    // --- The panel ----------------------------------------------------------

    function kindOf(n) {
      return (
        (n.kind === "entity" && t("type_" + n.type)) || t("kind_" + n.kind)
      );
    }

    // A button that goes to a point; `focus` moves there in the panel too
    function nodeButton(i) {
      return button(
        nodes[i].label,
        function () {
          select(i, { focus: true, center: true });
        },
        Object.assign(
          { class: "graph-link", "data-kind": nodes[i].kind },
          langOf(nodes[i]),
        ),
      );
    }

    function topicButton(topic) {
      return button(
        topic.label,
        function () {
          selectTopic(topic.id);
        },
        { class: "graph-link" },
      );
    }

    // A post of a topic: to be read at once, or to be seen on the map
    function postItem(i) {
      const n = nodes[i];
      // While the reader picks where to go, a post is that and not a way out
      if (wayFrom >= 0 || !n.url) return el("li", {}, [nodeButton(i)]);
      return el("li", {}, [
        el(
          "a",
          Object.assign(
            { href: n.url },
            langOf(n),
            n.lang && { hreflang: n.lang },
          ),
          [n.label],
        ),
        el("p", { class: "graph-meta" }, [
          n.date && el("time", { datetime: n.date }, [n.date]),
          button(
            t("topic_show"),
            function () {
              select(i, { focus: true, center: true });
            },
            {
              class: "graph-link",
              "aria-label": t("topic_show") + ": " + n.label,
            },
          ),
        ]),
      ]);
    }

    // A topic's posts, under its subjects. A phone's panel is low: there the
    // subjects start folded, so that the posts are in sight.
    function membersOf(members) {
      const part = function (isSubject) {
        return members.filter(function (i) {
          return (nodes[i].kind === "entity") === isSubject;
        });
      };
      const subjects = part(true);
      const posts = part(false).sort(byDate);
      const list = function (id, items, item) {
        return el(
          "ul",
          { class: "graph-members", "aria-labelledby": id },
          items.map(item),
        );
      };
      return [
        subjects.length > 0 &&
          el(
            "details",
            Object.assign(
              { class: "graph-fold" },
              !phone.matches && { open: "" },
            ),
            [
              el("summary", {}, [
                el("h3", { id: "graph-members-subjects" }, [t("kind_entity")]),
                el("span", {}, [String(subjects.length)]),
              ]),
              list("graph-members-subjects", subjects, function (i) {
                return el("li", {}, [nodeButton(i)]);
              }),
            ],
          ),
        posts.length > 0 &&
          el("div", { class: "graph-group" }, [
            el("h3", { id: "graph-members-posts" }, [t("kind_post")]),
            list("graph-members-posts", posts, postItem),
          ]),
      ];
    }

    // The heading, what is known of it, what can be done, then the rest
    // (which may be long). Returns the paragraph with the buttons.
    function show(title, about, rest, focus) {
      const heading = el("h2", { tabindex: "-1" }, [title]);
      const close = button(
        "",
        function () {
          clear(true);
        },
        { class: "graph-close", "aria-label": t("close") },
      );
      const actions = el("p", { class: "graph-actions" });
      panel.replaceChildren(
        close,
        heading,
        ...about.concat(actions, rest).filter(Boolean),
      );
      panel.hidden = false;
      panel.scrollTop = 0;
      findCovers();
      if (focus) heading.focus();
      return actions;
    }

    // The newest post first; what has no date by how much it matters
    function byDate(a, b) {
      const dates = [nodes[b].date || "", nodes[a].date || ""];
      return dates[0].localeCompare(dates[1]) || nodes[b].rank - nodes[a].rank;
    }

    function connections(i) {
      const groups = new Map();
      links[i].forEach(function (link) {
        const type = TYPES.includes(link.type) ? link.type : "other";
        // Being similar has no direction
        const key = (type === "similar" ? "out" : link.dir) + "_" + type;
        if (!groups.has(key)) groups.set(key, new Set());
        groups.get(key).add(link.to);
      });
      const order = function (key) {
        const type = TYPES.indexOf(key.split("_")[1]);
        return (type < 0 ? TYPES.length : type) * 2 + key.startsWith("in");
      };
      return Array.from(groups.keys())
        .sort(function (a, b) {
          return order(a) - order(b);
        })
        .map(function (key) {
          const id = "graph-group-" + key;
          const members = Array.from(groups.get(key)).sort(byDate);
          return el("div", { class: "graph-group" }, [
            el("h3", { id: id }, [t(key)]),
            el(
              "ul",
              { "aria-labelledby": id },
              members.map(function (to) {
                return el("li", {}, [nodeButton(to)]);
              }),
            ),
          ]);
        });
    }

    // How many posts name a subject, and from when to when
    function periodOf(i) {
      const years = new Map();
      links[i].forEach(function (link) {
        const date = nodes[link.to].date;
        if (date && link.dir === "in") years.set(link.to, date.slice(0, 4));
      });
      const all = Array.from(years.values()).sort();
      if (all.length === 0) return "";
      const from = all[0];
      const to = all[all.length - 1];
      return t("period", {
        count: all.length,
        years: from === to ? from : t("years", { from: from, to: to }),
      });
    }

    function showNode(i, focus) {
      const n = nodes[i];
      const topic = topicOf(n);
      const meta = el("p", { class: "graph-meta" }, [
        el("span", {}, [kindOf(n)]),
        n.date && el("time", { datetime: n.date }, [n.date]),
        n.kind === "entity" && el("span", {}, [periodOf(i)]),
        el("span", { "aria-hidden": "true" }, [
          "X " + Math.round(n.x) + " / Y " + Math.round(n.y),
        ]),
        n.bridge && el("strong", { class: "graph-bridge" }, [t("bridge")]),
      ]);
      const actions = show(
        el("span", langOf(n), [n.label]),
        [
          meta,
          topic &&
            el("p", { class: "graph-in-topic" }, [
              t("topic") + ": ",
              topicButton(topic),
            ]),
        ],
        [el("div", { class: "graph-groups" }, connections(i))],
        focus,
      );
      actions.prepend(
        button(
          t("path_from"),
          function () {
            wayFrom = i;
            showPicking();
            invalidate();
          },
          { class: "btn btn-action" },
        ),
      );
      if (n.url) {
        actions.prepend(
          el(
            "a",
            Object.assign(
              { class: "btn btn-action", href: n.url },
              n.lang && { hreflang: n.lang },
            ),
            [n.lang ? t("open_in") : t("open")],
          ),
        );
      }
    }

    function showPicking() {
      const start = t("path_start", { name: nodes[wayFrom].label });
      show(
        t("path_pick"),
        [el("p", {}, [start]), el("p", {}, [t("path_help")])],
        [
          el(
            "ul",
            {},
            topics.map(function (topic) {
              return el("li", {}, [topicButton(topic)]);
            }),
          ),
        ],
        true,
      );
      say(start + " " + t("path_pick"));
    }

    function showWay(from, to, focus) {
      const steps = state.way;
      const title = t("path_title", {
        from: nodes[from].label,
        to: nodes[to].label,
      });
      const text = steps
        ? t("path_found", { count: steps.length - 1 })
        : t("path_none");
      show(
        title,
        [el("p", {}, [text])],
        [
          steps &&
            el(
              "ol",
              { class: "graph-path" },
              steps.map(function (step) {
                const type = step.link && step.link.type;
                const known = TYPES.includes(type) ? type : "other";
                return el("li", {}, [
                  nodeButton(step.node),
                  step.link &&
                    el("span", { class: "graph-step" }, [
                      t(step.link.dir + "_" + known),
                    ]),
                ]);
              }),
            ),
        ],
        focus,
      );
      say(title + ": " + text);
    }

    // --- Selecting ----------------------------------------------------------

    function select(i, options) {
      if (wayFrom >= 0 && wayFrom !== i) {
        const from = wayFrom;
        wayFrom = -1;
        state = { node: -1, topic: -1, way: findWay(from, i) };
        if (!state.way) state.node = i;
        // All of the way is to be seen
        setClock(last);
        showWay(from, i, options.focus);
        if (state.way) {
          flowUntil = reducedMotion.matches ? 0 : performance.now() + FLOW_MS;
          fit(
            state.way.map(function (step) {
              return nodes[step.node];
            }),
          );
        }
        invalidate();
        return;
      }
      wayFrom = -1;
      hoverTopic = -1;
      if (run || isGone(i)) setClock(last);
      state = { node: i, topic: -1, way: null };
      if (!reducedMotion.matches) {
        pulse = {
          from: i,
          start: performance.now() + (options.after || 0),
          hit: new Set(
            links[i].map(function (link) {
              return link.to;
            }),
          ),
        };
      }
      showNode(i, options.focus);
      say(
        t("selected", {
          name: nodes[i].label,
          count: links[i].length,
        }),
      );
      if (options.center) {
        centerOn(i, Math.max(view.k, Math.min(fitScale * 3, MAX_ZOOM)));
      } else {
        uncover(i);
      }
      invalidate();
    }

    function selectTopic(id) {
      const topic = topics.find(function (o) {
        return o.id === id;
      });
      const members = byRank.filter(function (i) {
        return nodes[i].topic === id;
      });
      if (run || members.every(isGone)) setClock(last);
      // While the reader picks where to go, a topic is a step to a point of it
      state = { node: -1, topic: id, way: null };
      show(
        topic.label,
        [
          wayFrom >= 0 &&
            el("p", {}, [
              t("path_start", { name: nodes[wayFrom].label }),
              el("br"),
              t("path_pick"),
            ]),
          topic.period && el("p", { class: "graph-meta" }, [topic.period]),
          topic.summary && el("p", { class: "graph-summary" }, [topic.summary]),
        ],
        membersOf(members),
        true,
      );
      fit(
        members.map(function (i) {
          return nodes[i];
        }),
      );
      stage.scrollIntoView({ block: "nearest" });
    }

    function clear(focus) {
      wayFrom = -1;
      state = { node: -1, topic: -1, way: null };
      panel.hidden = true;
      panel.replaceChildren();
      findCovers();
      say("");
      if (focus) surprise.focus();
      invalidate();
    }

    // A post by chance, from any year: also where to go, while the reader
    // picks that
    function pickAny() {
      const posts = byRank.filter(function (i) {
        return nodes[i].kind !== "entity" && i !== state.node && i !== wayFrom;
      });
      if (posts.length === 0) return;
      const i = posts[Math.floor(Math.random() * posts.length)];
      setClock(last);
      const flies = !reducedMotion.matches;
      select(i, { focus: false, center: true, after: flies ? COMET_MS : 0 });
      if (flies) {
        comet = {
          to: i,
          start: performance.now(),
          side: Math.random() < 0.5 ? -1 : 1,
        };
      }
      stage.scrollIntoView({ block: "nearest", behavior: "instant" });
    }

    // --- The pointer --------------------------------------------------------

    function nodeAt(x, y, reach) {
      let best = -1;
      let bestDistance = Infinity;
      nodes.forEach(function (n, i) {
        if (!isBorn(n)) return;
        const d = Math.hypot(
          n.x * view.k + view.x - x,
          n.y * view.k + view.y - y,
        );
        if (d <= Math.max(radius(n) + 3, reach) && d < bestDistance) {
          best = i;
          bestDistance = d;
        }
      });
      return best;
    }

    // The topic whose name is there, or -1
    function nameAt(p) {
      const hit = nameBoxes.find(function (name) {
        const box = name[1];
        return (
          p.x > box[0] && p.x < box[2] && p.y > box[1] - 4 && p.y < box[3] + 4
        );
      });
      return hit ? hit[0] : -1;
    }

    function setHover(node, topic) {
      if (node === hover && topic === hoverTopic) return;
      hover = node;
      hoverTopic = topic;
      canvas.style.cursor = node >= 0 || topic >= 0 ? "pointer" : "";
      invalidate();
    }

    function bindPointer() {
      const pointers = new Map();
      let dragged = false;
      let start = null;
      const at = function (e) {
        const box = canvas.getBoundingClientRect();
        return { x: e.clientX - box.left, y: e.clientY - box.top };
      };
      on(canvas, "pointerdown", function (e) {
        if (e.button !== 0) return;
        if (pointers.size === 0) {
          dragged = false;
          start = at(e);
        } else {
          dragged = true; // a second finger: a pinch, not a tap
        }
        pointers.set(e.pointerId, at(e));
        canvas.setPointerCapture(e.pointerId);
      });
      on(canvas, "pointermove", function (e) {
        const p = at(e);
        const last = pointers.get(e.pointerId);
        if (!last) {
          if (e.pointerType !== "mouse") return;
          const i = nodeAt(p.x, p.y, 8);
          setHover(i, i >= 0 ? nodes[i].topic : nameAt(p));
          return;
        }
        if (!dragged && Math.hypot(p.x - start.x, p.y - start.y) < 5) return;
        dragged = true;
        moved = true;
        animation = null;
        const other = Array.from(pointers.keys()).find(function (id) {
          return id !== e.pointerId;
        });
        if (other === undefined) {
          view = {
            k: view.k,
            x: view.x + p.x - last.x,
            y: view.y + p.y - last.y,
          };
        } else {
          // Two fingers: the point under the still one stays there, and
          // each finger moves the map half as it moves in turn
          const o = pointers.get(other);
          const from = Math.hypot(last.x - o.x, last.y - o.y);
          const to = Math.hypot(p.x - o.x, p.y - o.y);
          if (from > 0) view = zoomedAt(view, o.x, o.y, to / from);
        }
        pointers.set(e.pointerId, p);
        invalidate();
      });
      on(canvas, "pointerup", function (e) {
        if (!pointers.delete(e.pointerId) || dragged) return;
        const p = at(e);
        const i = nodeAt(p.x, p.y, e.pointerType === "mouse" ? 8 : 18);
        if (i >= 0) select(i, { focus: false, center: false });
        else if (nameAt(p) >= 0) selectTopic(nameAt(p));
        else if (wayFrom < 0) clear(false);
      });
      on(canvas, "pointercancel", function (e) {
        pointers.delete(e.pointerId);
      });
      on(canvas, "pointerleave", function () {
        setHover(-1, -1);
      });
      // A plain scroll stays the page's; a trackpad pinch comes with ctrlKey
      on(
        canvas,
        "wheel",
        function (e) {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          const p = at(e);
          const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
          moved = true;
          animation = null;
          view = zoomedAt(view, p.x, p.y, Math.exp(-clamp(dy, -60, 60) * 0.01));
          invalidate();
        },
        { passive: false },
      );
    }

    function bind() {
      bindPointer();
      bindYears();
      on(surprise, "click", pickAny);
      on(similar, "change", invalidate);
      root
        .querySelectorAll("[data-pochi-graph-zoom]")
        .forEach(function (control) {
          on(control, "click", function () {
            const how = control.getAttribute("data-pochi-graph-zoom");
            if (how === "fit") {
              fit(nodes);
              return;
            }
            moved = true;
            moveTo(
              zoomedAt(
                animation ? animation.to : view,
                width / 2,
                height / 2,
                how === "in" ? 1.6 : 1 / 1.6,
              ),
            );
          });
        });
      root
        .querySelectorAll("[data-pochi-graph-topic]")
        .forEach(function (control) {
          control.hidden = false;
          on(control, "click", function () {
            selectTopic(Number(control.dataset.pochiGraphTopic));
          });
        });
      on(document, "keydown", function (e) {
        if (e.key !== "Escape" || e.isComposing) return;
        const active = document.activeElement;
        if (active !== document.body && !root.contains(active)) return;
        if (!panel.hidden) clear(root.contains(active));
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
      const size = new ResizeObserver(resize);
      size.observe(stage);
      abort.signal.addEventListener("abort", function () {
        classes.disconnect();
        size.disconnect();
        cancelAnimationFrame(frame);
      });
    }

    // What another look has to draw with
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
      isDrawn: isDrawn,
      isBorn: isBorn,
      isBusy: isBusy,
      radius: radius,
      isMarked: isMarked,
      strokeEdges: strokeEdges,
      strokeAll: strokeAll,
      strokeFocus: strokeFocus,
      drawFlow: drawFlow,
      drawPassing: drawPassing,
      flash: flash,
      drawLabels: drawLabels,
      // These change: they are read when they are needed
      get nodes() {
        return nodes;
      },
      get edges() {
        return edges;
      },
      get topics() {
        return topics;
      },
      get byRank() {
        return byRank;
      },
      get colors() {
        return colors;
      },
      get state() {
        return state;
      },
      get hoverTopic() {
        return hoverTopic;
      },
      get view() {
        return view;
      },
      get fitScale() {
        return fitScale;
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
        look = other && other(map);
        readColors();
        resize();
        if (look) look.load();
        bind();
        if (look) look.bind();
        [surprise, slider, player].forEach(function (control) {
          control.disabled = false;
        });
        root.dataset.ready = "true";
      })
      .catch(function (err) {
        if (abort.signal.aborted) return;
        console.warn("graph:", err);
        panel.replaceChildren(el("p", {}, [t("failed")]));
        panel.hidden = false;
      });

    return {
      root: root,
      destroy: function () {
        abort.abort();
      },
    };
  }

  function init() {
    const root = document.querySelector("[data-pochi-graph]");
    if (current && current.root !== root) {
      current.destroy();
      current = null;
    }
    if (!root || current) return;
    const name = root.dataset.look;
    const other = (window.__pochiGraphLooks || {})[name];
    // After a swap this can come before the page's own script, which has its
    // look and calls it again
    if (name !== "cyber" && !other) return;
    const config = root.querySelector("[data-pochi-graph-config]");
    current = create(root, JSON.parse(config.textContent), other);
  }

  window.__pochiGraph = init;
  document.addEventListener("pochi:afterSwap", init);
  // Loaded with defer: the page is there
  init();
})();

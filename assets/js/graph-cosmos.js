// The "cosmos" look of the knowledge graph's map: a night sky in dark, cut
// gems on a crystal lattice in light. graph.js keeps the map (its data, the
// view, what is selected) and calls this to draw it; a site picks the look
// with params.graph.look, and without this file graph.js draws the plain one
// ("cyber"), as it does here with forced colors.
//
// How much a point sparkles is not decoration: it says how recent the point
// is (its freshness), like the colors do.
(function () {
  "use strict";

  const TAU = Math.PI * 2;
  const REST_MS = 30000; // left alone this long, it stops by itself
  const FRAME_MS = 30; // sparkling needs no more than some 30 frames a second
  const LIT = 340; // how far the light turns a stone's planes, in px
  const STARS = 420; // the far ones, which mean nothing
  const FIGURE = 18; // how many of a topic's points its figure joins
  const CELL = 52; // the side of the lattice's triangles, in px
  const ROW = (CELL * Math.sqrt(3)) / 2;
  const PANE_REACH = 300; // how far the light reaches the lattice's panes
  const WORDS = ".graph-lead, .graph-help, .graph-under";
  // The gems by their token: a subject's, then the topics'
  const GEMS = ["entity", 1, 2, 3, 4, 5, 6];
  // A stone's planes, from the one in shadow to the one that shines: what is
  // mixed into its color, and how much
  const PLANES = [
    ["black", 34],
    ["black", 14],
    ["white", 0],
    ["white", 22],
    ["white", 44],
    ["white", 68],
    ["white", 92],
  ];
  // The colors the light splits into on the lattice: gem, radius, strength
  const SPECTRUM = [
    [4, 150, 42],
    [1, 240, 40],
    [0, 330, 26],
  ];

  // The same "random" number every time, so nothing jumps between two draws
  function seed(i, k) {
    const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  }

  function wrap(v, m) {
    return ((v % m) + m) % m;
  }

  // Shapes of light are drawn once, in one color, and stamped
  function sprite(size, paint, color) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    paint(g, size / 2);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, size, size);
    return c;
  }

  // A round light: `stops` are [place, opacity]
  function round(stops) {
    return function (g, r) {
      const f = g.createRadialGradient(r, r, 0, r, r, r);
      stops.forEach(function (stop) {
        f.addColorStop(stop[0], "rgba(0, 0, 0, " + stop[1] + ")");
      });
      g.fillStyle = f;
      g.fillRect(0, 0, r * 2, r * 2);
    };
  }

  const soft = round([
    [0, 1],
    [0.18, 0.55],
    [0.45, 0.16],
    [1, 0],
  ]);
  const mist = round([
    [0, 0.9],
    [0.5, 0.35],
    [1, 0],
  ]);

  // Four thin points of light
  function flare(g, r) {
    [0, 1].forEach(function (turn) {
      g.save();
      g.translate(r, r);
      g.rotate((turn * Math.PI) / 2);
      const f = g.createLinearGradient(-r, 0, r, 0);
      f.addColorStop(0, "rgba(0, 0, 0, 0)");
      f.addColorStop(0.5, "rgba(0, 0, 0, 1)");
      f.addColorStop(1, "rgba(0, 0, 0, 0)");
      g.fillStyle = f;
      g.beginPath();
      g.moveTo(-r, 0);
      g.lineTo(0, -r * 0.045);
      g.lineTo(r, 0);
      g.lineTo(0, r * 0.045);
      g.closePath();
      g.fill();
      g.restore();
    });
  }

  function stamp(g, img, x, y, r, alpha) {
    if (alpha <= 0.01) return;
    g.globalAlpha = Math.min(1, alpha);
    g.drawImage(img, x - r, y - r, r * 2, r * 2);
  }

  function cosmos(map) {
    const clamp = map.clamp;
    const still = map.root.querySelector("[data-pochi-graph-still]");
    // What the map lies on. It runs on behind the title on a narrow screen,
    // so it is not the map's own canvas.
    const ground = map.el("canvas", {
      class: "graph-ground",
      "aria-hidden": "true",
    });
    // The lines and the names change only with the view and the selection:
    // they are kept between the frames of the sparkle
    const lines = document.createElement("canvas");
    const names = document.createElement("canvas");
    const traits = []; // for each node, how it twinkles and lies
    const figures = new Map(); // topic id -> the lines of its figure
    const glow = new Map(); // topic id -> 0 to 1, how far its figure stands out
    const far = [];
    let dark = false;
    let gems = []; // for each gem and shade, the colors of its planes
    let rims = [];
    let spectrum = [];
    let sprites = {};
    let grid = "";
    let groundSeen = "";
    let words = []; // where words lie on the ground, as [left, top, right, bottom]
    let stopped = false; // by the button
    let inView = true;
    let calm = 1; // 1 sparkles, 0 is at rest
    let lastTouch = performance.now();
    let lastFrame = 0;
    // Where the light is, and where it goes: to the pointer while it is over
    // the map ("held"), else it wanders
    const light = { x: 0, y: 0, toX: 0, toY: 0, held: false };

    map.root.querySelector(".graph-view").prepend(ground);

    function moving() {
      return !stopped && !map.reducedMotion.matches;
    }

    // --- Preparing ----------------------------------------------------------

    // Each topic's figure: its brightest points, joined by the shortest of
    // the lines that are in the data. No line is made up.
    function figureOf(topic) {
      const nodes = map.nodes;
      const stars = map.byRank
        .filter(function (i) {
          return nodes[i].topic === topic.id;
        })
        .slice(0, FIGURE);
      const group = new Map(
        stars.map(function (i) {
          return [i, i];
        }),
      );
      const top = function (i) {
        return group.get(i) === i ? i : top(group.get(i));
      };
      const lengthOf = function (e) {
        const a = nodes[e.from];
        const b = nodes[e.to];
        const length = Math.hypot(a.x - b.x, a.y - b.y);
        return e.type === "similar" ? length * 3 : length;
      };
      return map.edges
        .filter(function (e) {
          return group.has(e.from) && group.has(e.to);
        })
        .sort(function (a, b) {
          return lengthOf(a) - lengthOf(b);
        })
        .filter(function (e) {
          const a = top(e.from);
          const b = top(e.to);
          if (a === b) return false;
          group.set(a, b);
          return true;
        });
    }

    function load() {
      map.nodes.forEach(function (_, i) {
        traits.push({
          lie: seed(i, 1),
          speed: 0.5 + seed(i, 2) * 1.1,
          turn: seed(i, 3) * TAU,
        });
      });
      map.topics.forEach(function (topic) {
        figures.set(topic.id, figureOf(topic));
        glow.set(topic.id, 0);
      });
      for (let i = 0; i < STARS; i++) {
        far.push({
          x: seed(i, 5),
          y: seed(i, 6),
          depth: 0.04 + seed(i, 7) * 0.14,
          size: 0.35 + Math.pow(seed(i, 8), 3) * 0.9,
          alpha: 0.15 + seed(i, 9) * 0.5,
        });
      }
      light.x = light.toX = map.width / 2;
      light.y = light.toY = map.height / 3;
    }

    // `read` resolves a CSS color for the canvas
    function recolor(read) {
      // Without light-dark() the tokens are light, whatever the class says
      dark =
        document.documentElement.classList.contains("dark") &&
        CSS.supports("color", "light-dark(#000, #fff)");
      map.root.dataset.cosmos = dark ? "stars" : "gems";
      const own = GEMS.map(function (gem) {
        const kind = dark ? (gem === "entity" ? "" : "post-") : "gem-";
        return "var(--pochi-graph-" + kind + gem + ")";
      });
      const steps = function (make) {
        const all = [];
        for (let s = 0; s <= map.SHADES; s++) all.push(make(s / map.SHADES));
        return all;
      };
      const mix = function (a, percent, b) {
        return "color-mix(in oklab, " + a + " " + percent + "%, " + b + ")";
      };
      gems = own.map(function (color) {
        return steps(function (share) {
          // A stone left alone turns clear, like rock crystal, not grey
          const base = dark
            ? mix(color, share * 100, "var(--pochi-graph-old)")
            : mix(color, 26 + 74 * share, "var(--pochi-graph-gem-clear)");
          return PLANES.map(function (plane) {
            return read(mix(base, 100 - plane[1], plane[0]));
          });
        });
      });
      // The rim keeps its contrast with the ground, however clear the stone
      rims = GEMS.map(function (gem) {
        return steps(function (share) {
          return read(
            mix(
              "var(--pochi-graph-rim-" + gem + ")",
              55 + 45 * share,
              "var(--pochi-graph-rim-clear)",
            ),
          );
        });
      });
      spectrum = SPECTRUM.map(function (band) {
        const color = gems[band[0]][map.SHADES][3];
        const clear = function (percent) {
          return read(
            "color-mix(in srgb, " + color + " " + percent + "%, transparent)",
          );
        };
        // Not `transparent`: that is black, and would grey the fade
        return { radius: band[1], color: clear(band[2]), none: clear(0.1) };
      });
      grid = read("var(--pochi-graph-grid)");
      sprites = {
        glow: own.map(function (color) {
          return sprite(96, soft, read(color));
        }),
        mist: own.map(function (color) {
          return sprite(256, mist, read(color));
        }),
        flare: own.map(function (color) {
          return sprite(192, flare, read(mix(color, dark ? 55 : 100, "white")));
        }),
        white: sprite(192, flare, "white"),
        spark: sprite(96, soft, "white"),
      };
      groundSeen = "";
    }

    // With forced colors graph.js draws the plain look
    function hide() {
      delete map.root.dataset.cosmos;
    }

    // --- The ground ---------------------------------------------------------

    // The lines of the lattice, for a window of w x h moved by (dx, dy)
    function lattice(w, h, dx, dy) {
      const path = new Path2D();
      const lean = h / Math.sqrt(3); // how far a line moves over the height
      const start = CELL * Math.ceil(lean / CELL);
      for (let y = wrap(dy, ROW); y < h; y += ROW) {
        path.moveTo(0, y);
        path.lineTo(w, y);
      }
      const right = wrap(dx - dy / Math.sqrt(3), CELL) - start - CELL;
      for (let x = right; x < w; x += CELL) {
        path.moveTo(x, 0);
        path.lineTo(x + lean, h);
      }
      const left = wrap(dx + dy / Math.sqrt(3), CELL);
      for (let x = left; x < w + lean; x += CELL) {
        path.moveTo(x, 0);
        path.lineTo(x - lean, h);
      }
      return path;
    }

    // The words over the map, seen from the ground's corner
    function findWords() {
      const base = ground.getBoundingClientRect();
      words = Array.from(map.root.querySelectorAll(WORDS), function (node) {
        const box = node.getBoundingClientRect();
        return [
          box.left - base.left,
          box.top - base.top,
          box.right - base.left,
          box.bottom - base.top,
        ];
      });
    }

    // Panes of the crystal near the light catch it, each in its turn. Not
    // the ones under words, which would lose their contrast.
    function panes(g, dx, dy, lx, ly) {
      const mixed = [4, 2, 5, 1, 0];
      const firstRow = Math.floor((ly - PANE_REACH - dy) / ROW);
      const lastRow = (ly + PANE_REACH - dy) / ROW;
      for (let row = firstRow; row <= lastRow; row++) {
        const y = dy + row * ROW;
        const x0 = dx + (row * CELL) / 2;
        const first = Math.floor((lx - PANE_REACH - x0) / CELL);
        const last = (lx + PANE_REACH - x0) / CELL;
        for (let column = first; column <= last; column++) {
          const x = x0 + column * CELL;
          for (let half = 0; half < 2; half++) {
            const id = row * 211 + column * 97 + half * 31;
            const toX = lx - x - (half ? 0 : CELL / 2);
            const toY = ly - y - ROW * (half ? 0.67 : 0.33);
            const near = 1 - Math.hypot(toX, toY) / PANE_REACH;
            if (near <= 0) continue;
            const left = x - (half ? CELL / 2 : 0);
            const covered = words.some(function (box) {
              return (
                left < box[2] &&
                left + CELL > box[0] &&
                y < box[3] &&
                y + ROW > box[1]
              );
            });
            if (covered) continue;
            const turn = seed(id, 14) * TAU + (lx + ly) / 260;
            const face = Math.cos(turn - 2 * Math.atan2(toY, toX));
            if (face <= 0.1) continue;
            const gem = mixed[Math.floor(seed(id, 15) * mixed.length)];
            g.globalAlpha = face * near * 0.3;
            g.fillStyle = gems[gem][map.SHADES][4];
            g.beginPath();
            g.moveTo(x, y);
            if (half) g.lineTo(x - CELL / 2, y + ROW);
            else g.lineTo(x + CELL, y);
            g.lineTo(x + CELL / 2, y + ROW);
            g.closePath();
            g.fill();
          }
        }
      }
      g.globalAlpha = 1;
    }

    // It moves slower than the map, as what is far away does
    function drawGround() {
      const box = ground.parentElement;
      const w = box.clientWidth;
      const h = box.clientHeight;
      const lx = light.x;
      const ly = light.y + map.stage.offsetTop;
      const seen = [w, h, Math.round(map.view.x), Math.round(map.view.y)]
        .concat(dark ? [] : [Math.round(lx), Math.round(ly)])
        .join();
      if (seen === groundSeen) return;
      groundSeen = seen;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixels = [Math.round(w * dpr), Math.round(h * dpr)];
      if (ground.width !== pixels[0] || ground.height !== pixels[1]) {
        ground.width = pixels[0];
        ground.height = pixels[1];
      }
      const g = ground.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const ox = map.view.x - map.width / 2;
      const oy = map.view.y - map.height / 2;
      if (dark) {
        g.fillStyle = map.colors.label;
        far.forEach(function (s) {
          g.globalAlpha = s.alpha;
          g.fillRect(
            wrap(s.x * w * 1.2 + ox * s.depth, w + 20),
            wrap(s.y * h * 1.2 + oy * s.depth, h + 20),
            s.size,
            s.size,
          );
        });
        g.globalAlpha = 1;
        return;
      }
      const dx = ox * 0.12;
      const dy = oy * 0.12;
      const path = lattice(w, h, dx, dy);
      panes(g, dx, dy, lx, ly);
      g.lineWidth = 1;
      g.strokeStyle = grid;
      g.stroke(path);
      // Where the light falls, the lines split it into colors
      spectrum.forEach(function (band, i) {
        const inner = Math.max(0, band.radius - 190);
        const f = g.createRadialGradient(lx, ly, inner, lx, ly, band.radius);
        f.addColorStop(0, i ? band.none : band.color);
        f.addColorStop(0.5, band.color);
        f.addColorStop(1, band.none);
        g.strokeStyle = f;
        g.stroke(path);
      });
    }

    // --- The points ---------------------------------------------------------

    function gemOf(n) {
      return n.kind === "entity"
        ? 0
        : (Math.abs(n.topic) % map.POST_COLORS) + 1;
    }

    // How bright a point is now, from 0 to about 1. (x, y) is its place.
    function shine(i, x, y, now) {
      const trait = traits[i];
      const live = 0.25 + 0.75 * (map.nodes[i].shade / map.SHADES);
      const toX = light.x - x;
      const toY = light.y - y;
      const away = Math.hypot(toX, toY);
      if (dark) {
        const s = (now / 1000) * trait.speed;
        const wave =
          0.5 +
          0.5 * Math.sin(s * 1.9 + trait.turn) * Math.sin(s * 0.73 + trait.lie);
        let b = 0.22 + calm * live * Math.pow(wave, 2.2) * 0.85;
        if (light.held) {
          b += 0.75 * Math.pow(Math.max(0, 1 - away / 170), 1.5);
        }
        return b;
      }
      // A stone flashes when the light passes its own angle
      const angle = Math.atan2(toY, toX) + away * 0.006;
      const drift = calm ? (now / 5200) * trait.speed : 0;
      const own = Math.cos(angle * 2 + trait.turn + drift);
      const near = light.held ? Math.max(0, 1 - away / 420) : 0.4;
      return (
        Math.pow(Math.max(0, own), 14) *
        live *
        (0.75 + 0.45 * near) *
        (0.25 + 0.75 * calm)
      );
    }

    function star(g, i, x, y, r, b, faded) {
      const n = map.nodes[i];
      const gem = gemOf(n);
      const live = n.shade / map.SHADES;
      if (!faded) {
        g.globalCompositeOperation = "lighter";
        stamp(
          g,
          sprites.glow[gem],
          x,
          y,
          r * (3.2 + 2.4 * b),
          (0.16 + 0.34 * live) * (0.45 + b),
        );
        if (n.rank > 1.15 && live > 0.2) {
          stamp(
            g,
            sprites.flare[gem],
            x,
            y,
            r * (2.6 + 4.6 * b),
            0.15 + 0.85 * b * live,
          );
        }
        g.globalCompositeOperation = "source-over";
      }
      g.globalAlpha = faded ? 0.2 : 1;
      g.fillStyle = gems[gem][n.shade][2];
      g.beginPath();
      if (n.kind === "entity") {
        // Four points, so that a subject is not told by its color alone
        for (let k = 0; k < 8; k++) {
          const reach = r * (k % 2 ? 0.525 : 1.75);
          const a = (k / 8) * TAU - Math.PI / 2;
          g.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
        }
        g.closePath();
      } else {
        g.arc(x, y, r * 0.82, 0, TAU);
      }
      g.fill();
      if (!faded && live > 0.2) {
        stamp(g, sprites.spark, x, y, r * (0.7 + 0.5 * b), 0.5 + 0.5 * b);
      }
    }

    // The corners of a stone: a post's is round, a subject's a lozenge
    function corners(n, turn, x, y, r) {
      const lozenge = n.kind === "entity";
      const sides = lozenge ? 4 : r < 5 ? 6 : 8;
      const all = [];
      for (let k = 0; k < sides; k++) {
        const a = turn + (k / sides) * TAU;
        const reach = r * (lozenge ? 1.55 : 1.08);
        all.push([
          x + Math.cos(a) * reach * (lozenge && k % 2 ? 0.8 : 1),
          y + Math.sin(a) * reach,
        ]);
      }
      return all;
    }

    function outline(g, points) {
      g.beginPath();
      points.forEach(function (p) {
        g.lineTo(p[0], p[1]);
      });
      g.closePath();
    }

    function stone(g, i, x, y, r, b, faded) {
      const n = map.nodes[i];
      const gem = gemOf(n);
      const planes = gems[gem][n.shade];
      const live = n.shade / map.SHADES;
      const away = Math.hypot(light.x - x, light.y - y) || 1;
      const ux = (light.x - x) / away; // toward the light
      const uy = (light.y - y) / away;
      const angle = Math.atan2(uy, ux);
      const near = Math.max(0, 1 - away / LIT);
      if (!faded) {
        // The color it throws on the ground, away from the light
        stamp(
          g,
          sprites.glow[gem],
          x - ux * r * 1.1,
          y - uy * r * 1.1 + r * 0.3,
          r * (2.5 + near),
          (0.34 + 0.26 * near) * (0.3 + 0.7 * live),
        );
      }
      g.globalAlpha = faded ? 0.22 : 1;
      const turn = n.kind === "entity" ? -Math.PI / 2 : traits[i].turn;
      const outer = corners(n, turn, x, y, r);
      // The flat top, on a stone big enough to show one
      const size = r < 3 ? 0 : 0.52;
      const inner = outer.map(function (p) {
        return [x + (p[0] - x) * size, y + (p[1] - y) * size];
      });
      outer.forEach(function (p, k) {
        const next = (k + 1) % outer.length;
        const face = turn + ((k + 0.5) / outer.length) * TAU;
        // Every stone lies a little differently, so they catch it in turn
        const up = Math.cos(face - angle + (traits[i].lie - 0.5) * 1.6);
        const bright = 2.7 + up * (2.3 + near * 1.4) + (k % 2 ? 0.8 : -0.4);
        g.fillStyle = planes[clamp(Math.round(bright), 0, PLANES.length - 1)];
        outline(g, [p, outer[next], inner[next], inner[k]]);
        g.fill();
      });
      if (size) {
        const bright = Math.round(3 + b * 2 + near);
        g.fillStyle = planes[clamp(bright, 0, PLANES.length - 1)];
        outline(g, inner);
        g.fill();
      }
      outline(g, outer);
      g.strokeStyle = rims[gem][n.shade];
      g.lineWidth = r < 4 ? 0.7 : 1;
      g.stroke();
      if (!faded && b > 0.2) {
        // White does not show on white: the glint sits in the stone's color
        const glint = (b - 0.2) / 0.8;
        const gx = x + ux * r * 0.45;
        const gy = y + uy * r * 0.45;
        stamp(g, sprites.glow[gem], gx, gy, r * 2.6 + 9 * glint, 0.75 * glint);
        stamp(g, sprites.flare[gem], gx, gy, r * 2.4 + 24 * glint, glint);
        stamp(g, sprites.white, gx, gy, r * 1.8 + 15 * glint, glint);
        stamp(g, sprites.spark, gx, gy, r * 0.5 + 3 * glint, glint);
      }
    }

    function drawPoint(g, i, faded, now) {
      const n = map.nodes[i];
      const x = n.x * map.view.k + map.view.x;
      const y = n.y * map.view.k + map.view.y;
      if (!map.isBorn(n)) return;
      if (x < -40 || y < -40 || x > map.width + 40 || y > map.height + 40) {
        return;
      }
      // A stone needs room for its planes
      const r = map.radius(n) * (dark ? 1.05 : 1.65);
      const b = faded
        ? 0
        : clamp(shine(i, x, y, now) + map.flash(i, now), 0, 1.25);
      (dark ? star : stone)(g, i, x, y, r, b, faded);
      g.globalAlpha = 1;
      if (map.isMarked(i)) {
        g.beginPath();
        g.arc(x, y, r * 1.3 + 6, 0, TAU);
        g.strokeStyle = map.colors.strong;
        g.lineWidth = 1.75;
        g.stroke();
      }
    }

    // --- The lines ----------------------------------------------------------

    function drawLines(g, focus) {
      const view = map.view;
      if (dark) {
        // Clouds in the topics' colors
        g.globalCompositeOperation = "lighter";
        map.topics.forEach(function (topic) {
          if (topic.size < 8) return;
          // A cloud grows with its topic
          const size = map.nodes.filter(function (n) {
            return n.topic === topic.id && map.isBorn(n);
          }).length;
          stamp(
            g,
            sprites.mist[(Math.abs(topic.id) % map.POST_COLORS) + 1],
            topic.x * view.k + view.x,
            topic.y * view.k + view.y,
            Math.sqrt(size) * 58 * view.k,
            focus && map.state.topic !== topic.id ? 0.05 : 0.13,
          );
        });
        g.globalCompositeOperation = "source-over";
      }
      // The figures stand out; the other lines come forward with the zoom
      const zoom = view.k / map.fitScale;
      g.globalAlpha = focus ? 0.16 : clamp(0.16 + (zoom - 1) * 0.2, 0.16, 0.7);
      map.strokeAll(g);
      figures.forEach(function (figure, id) {
        const on = glow.get(id);
        g.globalAlpha = focus ? 0.12 : 0.5 + 0.5 * on;
        map.strokeEdges(
          g,
          figure.filter(map.isDrawn),
          map.colors.strong,
          0.8 + 0.9 * on,
        );
      });
      g.globalAlpha = 1;
      map.strokeFocus(g, focus);
    }

    // --- What passes over the map ------------------------------------------

    function spark(g, n, x, y, size) {
      g.globalCompositeOperation = dark ? "lighter" : "source-over";
      stamp(g, sprites.glow[gemOf(n)], x, y, size, 0.95);
      stamp(g, sprites.spark, x, y, size * 0.45, 1);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
    }

    // A shooting star in dark, a ray split by a prism in light
    function bands() {
      if (dark) return [[map.colors.label, 0, 2.4]];
      return [0, 6, 1, 2, 4].map(function (gem, i) {
        return [gems[gem][map.SHADES][2], i - 2, 3];
      });
    }

    // --- Frames -------------------------------------------------------------

    // Something to draw on that is as big as the map
    function layer(canvas) {
      const size = map.canvas;
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
      }
      const g = canvas.getContext("2d");
      const dpr = size.width / Math.max(1, map.width);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, map.width, map.height);
      return g;
    }

    // The figure of the topic the pointer is on comes forward. Returns whether
    // one is on its way.
    function moveGlow() {
      let moves = false;
      glow.forEach(function (is, id) {
        const goal = id === map.hoverTopic ? 1 : 0;
        if (is === goal) return;
        const next = is + (goal - is) * 0.16;
        const there = map.reducedMotion.matches || Math.abs(goal - next) < 0.02;
        glow.set(id, there ? goal : next);
        moves = true;
      });
      return moves;
    }

    // `changed`: the view, the selection or the colors are not what they were
    // at the last call. Returns whether it goes on moving by itself.
    function draw(g, focus, now, changed) {
      const glows = moveGlow();
      const onlySparkles = !changed && !light.held && !glows && !map.isBusy();
      if (onlySparkles && now - lastFrame < FRAME_MS) return true;
      lastFrame = now;
      const awake = moving() && now - lastTouch < REST_MS;
      const goal = awake ? 1 : 0;
      if (map.reducedMotion.matches) {
        calm = 0;
        light.x = map.width * 0.6;
        light.y = map.height * 0.2;
      } else {
        // Stopped by the button it settles at once, else slowly
        calm += (goal - calm) * (stopped ? 0.3 : 0.04);
        if (Math.abs(goal - calm) < 0.01) calm = goal;
        // The page can lead the light (graph-year.js); the graph's does not
        const led = map.lead && map.lead(now);
        if (led) {
          light.toX = led[0];
          light.toY = led[1];
        } else if (!light.held && awake) {
          light.toX = map.width * (0.5 + 0.42 * Math.sin(now / 6100));
          light.toY = map.height * (0.42 + 0.36 * Math.sin(now / 4700 + 1));
        }
        light.x += (light.toX - light.x) * 0.14;
        light.y += (light.toY - light.y) * 0.14;
      }
      if (changed) findWords();
      drawGround();
      if (changed || glows) drawLines(layer(lines), focus);
      if (changed) map.drawLabels(layer(names), focus);
      g.clearRect(0, 0, map.width, map.height);
      g.drawImage(lines, 0, 0, map.width, map.height);
      map.drawFlow(g, now);
      // The ones that stand out go on top of the faded ones
      if (focus) {
        map.byRank.forEach(function (i) {
          if (!focus.has(i)) drawPoint(g, i, true, now);
        });
      }
      map.byRank.forEach(function (i) {
        if (!focus || focus.has(i)) drawPoint(g, i, false, now);
      });
      map.drawPassing(g, now);
      g.drawImage(names, 0, 0, map.width, map.height);
      const drifts =
        light.held &&
        !map.reducedMotion.matches &&
        Math.hypot(light.toX - light.x, light.toY - light.y) > 0.5;
      return glows || (inView && (calm > 0 || awake || drifts));
    }

    // --- The reader ---------------------------------------------------------

    // Any use of the page wakes the sparkle that stopped by itself
    function touch() {
      const slept = performance.now() - lastTouch >= REST_MS;
      lastTouch = performance.now();
      if (slept) map.wake();
    }

    function bind() {
      ["pointerdown", "pointermove", "keydown", "wheel"].forEach(
        function (type) {
          map.on(document, type, touch, { passive: true });
        },
      );
      const follow = function (e) {
        // The light stands still with reduced motion
        if (map.reducedMotion.matches) return;
        const box = map.canvas.getBoundingClientRect();
        light.toX = e.clientX - box.left;
        light.toY = e.clientY - box.top;
        light.held = true;
        map.wake();
      };
      const release = function () {
        light.held = false;
        map.wake();
      };
      map.on(map.stage, "pointermove", follow);
      map.on(map.stage, "pointerdown", follow);
      map.on(map.stage, "pointerleave", release);
      map.on(map.stage, "pointercancel", release);
      map.on(map.stage, "pointerup", function (e) {
        if (e.pointerType !== "mouse") release();
      });
      map.on(map.reducedMotion, "change", map.wake);
      map.on(still, "click", function () {
        stopped = !stopped;
        still.setAttribute("aria-pressed", String(stopped));
        touch();
        map.wake();
      });
      const seen = new IntersectionObserver(function (entries) {
        inView = entries[entries.length - 1].isIntersecting;
        if (inView) map.wake();
      });
      seen.observe(map.stage);
      map.signal.addEventListener("abort", function () {
        seen.disconnect();
      });
    }

    return {
      load: load,
      recolor: recolor,
      hide: hide,
      draw: draw,
      spark: spark,
      bands: bands,
      point: drawPoint,
      bind: bind,
    };
  }

  window.__pochiGraphLooks = Object.assign(window.__pochiGraphLooks || {}, {
    cosmos: cosmos,
  });
})();

// Shared by the dashboard loader and the standalone preview.
// After editing, run `node scripts/sync-chem-preview.mjs` in frontend.
export const loadingSpeed = 1.5;
export const animations = [
  { key: "benzene", duration: 5.2, size: 350, reset: 0 },
  { key: "da", duration: 4.6, size: 326, reset: 0.48 },
  { key: "ester", duration: 9.4, size: 322, reset: 0.48 },
  { key: "chlorine", duration: 9.2, size: 310, reset: 0 },
] as const;

type Point = [number, number];
type Animation = (typeof animations)[number];

const ink = "#101211",
  green = "#096047",
  atomGreen = "#074b35";
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function ease(t: number, a: number, b: number) {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}
const point = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const offset = (p: Point, x: number, y: number): Point => [p[0] + x, p[1] + y];
const polar = (p: Point, r: number, angle: number) => offset(p, r * Math.cos(angle), r * Math.sin(angle));
const mid = (a: Point, b: Point) => point(a, b, 0.5);
const xy = (p: Point) => p.map((n) => n.toFixed(2)).join(" ");
const tau = Math.PI * 2;

// Reuse SVG nodes across frames. No image sequence or external renderer is needed.
export function createChemistryRenderer(svg: SVGSVGElement) {
  const ns = "http://www.w3.org/2000/svg";
  const primaryScene = document.createElementNS(ns, "g");
  const nextScene = document.createElementNS(ns, "g");
  svg.replaceChildren(primaryScene, nextScene);
  let cursor = 0;
  let scene = primaryScene;
  function draw(tag: "path" | "circle" | "text", attrs: Record<string, string | number>, label = "") {
    let el = scene.children.item(cursor++);
    if (!el || el.localName !== tag) {
      const node = document.createElementNS(ns, tag);
      if (el) el.replaceWith(node);
      else scene.append(node);
      el = node;
    }
    for (const [key, val] of Object.entries(attrs)) {
      const str = String(val);
      if (el.getAttribute(key) !== str) el.setAttribute(key, str);
    }
    if (tag === "text" && el.textContent !== label) el.textContent = label;
  }
  function path(d: string, color = ink, w = 4, alpha = 1, fill = "none", dash = "none") {
    draw("path", {
      d,
      stroke: color,
      "stroke-width": w,
      opacity: clamp(alpha),
      fill,
      "stroke-dasharray": dash,
    });
  }
  function segment(a: Point, b: Point, color = ink, w = 4, alpha = 1, dash?: string) {
    path("M" + xy(a) + "L" + xy(b), color, w, alpha, "none", dash);
  }
  // Atom centres are distinct from bond ends, so flying labels never mask a bond.
  function bond(a: Point, b: Point, padA = 0, padB = 0, opacity = 1, color = ink, w = 4) {
    const d = Math.max(0.001, Math.hypot(b[0] - a[0], b[1] - a[1]));
    segment(point(a, b, padA / d), point(b, a, padB / d), color, w, d > padA + padB ? opacity : 0);
  }
  function dot(p: Point, r = 4, color = green, alpha = 1) {
    draw("circle", { cx: p[0], cy: p[1], r, fill: color, opacity: clamp(alpha) });
  }
  function text(p: Point, s: string, size = 37, color = ink, alpha = 1, italic = false) {
    draw(
      "text",
      {
        x: p[0],
        y: p[1] + size * 0.33,
        "font-size": size,
        "font-family": '"Times New Roman", "Liberation Serif", serif',
        "text-anchor": "middle",
        fill: color,
        opacity: clamp(alpha),
        "font-style": italic ? "italic" : "normal",
      },
      s,
    );
  }
  function methyl(p: Point, side: -1 | 1, alpha = 1, size = 36) {
    text(p, "C", size, ink, alpha);
    text(offset(p, side < 0 ? -size : 0.71 * size, 0), "H", size, ink, alpha);
    text(offset(p, side < 0 ? -0.45 * size : 1.25 * size, 0.25 * size), "3", 0.63 * size, ink, alpha);
  }
  // Animate a curved electron arrow by splitting a Bézier curve at its moving tip.
  // A full head denotes a pair, and a fishhook denotes a single electron.
  function arrow(
    a: Point,
    c: Point,
    b: Point,
    t: number,
    start: number,
    end: number,
    fade: number,
    hook = 0,
  ) {
    const u = ease(t, start, end),
      opacity = ease(u, 0, 0.18) * (1 - ease(t, fade, fade + 0.23));
    const q = point(a, c, u),
      tip = point(q, point(c, b, u), u);
    const angle = Math.atan2(tip[1] - q[1], tip[0] - q[0]);
    const l = polar(tip, 13, angle + Math.PI - 0.48),
      r = polar(tip, 13, angle + Math.PI + 0.48);
    path("M" + xy(a) + "Q" + xy(q) + " " + xy(tip), green, 2.9, opacity);
    if (hook) segment(tip, hook > 0 ? l : r, green, 3.2, opacity);
    else path("M" + xy(l) + "L" + xy(tip) + "L" + xy(r) + "Z", green, 1.4, opacity, green);
  }

  // Each line bends continuously into a 120° arc. At closure the three seams
  // rotate by 60° invisibly, so the next straight lines occupy alternate edges.
  function benzene(t: number) {
    const center: Point = [280, 170],
      radius = 126,
      half = 2.6;
    const s = t % half,
      state = t < half ? 0 : 1;
    const bend = ease(s, 0.24, 1.12) * (1 - ease(s, 1.48, 2.36));
    const set = state + (s >= 1.3 ? 1 : 0);
    let ring = "";
    for (let i = 0; i < 6; i++) ring += (i ? "L" : "M") + xy(polar(center, radius, tau * (i / 6 - 0.25)));
    path(ring + "Z", ink, 5.5);
    for (let i = 0; i < 3; i++) {
      const angle = ((2 * i + set - 1) * tau) / 6;
      const base = polar(center, 86, angle);
      let d = "";
      for (let j = 0; j <= 36; j++) {
        const u = j / 18 - 1;
        const line = polar(base, 43 * u, angle + tau / 4);
        const arc = polar(center, 75, angle + (u * tau) / 6);
        d += (j ? "L" : "M") + xy(point(line, arc, bend));
      }
      path(d, green, 5.9);
    }
  }

  function cycloaddition(t: number) {
    const approach = ease(t, 0.14, 1.45),
      react = ease(t, 2.06, 2.98);
    const center: Point = [280, mix(130, 170, approach)],
      radius = 108;
    const pts = Array.from({ length: 6 }, (_, i) => {
      const v = polar(center, radius, ((i + 3) * tau) / 6);
      return i < 4 ? v : offset(v, 0, 76 * (1 - approach));
    });
    const edge = (i: number): [Point, Point] => [pts[i], pts[(i + 1) % 6]];
    function inside(i: number): [Point, Point] {
      const [a, b] = edge(i),
        angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      return [polar(point(a, b, 0.12), 16, angle + tau / 4), polar(point(a, b, 0.88), 16, angle + tau / 4)];
    }
    path("M" + pts.slice(0, 4).map(xy).join("L"), ink, 5);
    segment(...edge(4), ink, 5);
    text([280, 205], "+", 38, "#999", 1 - ease(t, 0.15, 0.81));
    for (const i of [3, 5]) {
      const [a, b] = edge(i);
      segment(a, b, "#579981", 3, ease(t, 0.87, 1.53) * (1 - ease(t, 2.35, 2.95)), "5 10");
    }
    // All three π bonds advance in the same step. The central C–C gains a π bond.
    for (const i of [0, 2, 4]) {
      const old = inside(i),
        next = i === 0 ? inside(1) : edge(i + 1);
      const a = mid(...old),
        b = mid(...next);
      const control = point(mid(a, b), center, 0.6);
      arrow(point(a, center, 0.1), control, point(b, center, 0.1), t, 1.05, 1.89, 2.21);
      const shift = ease(react, 0.02, 0.98);
      const moving: [Point, Point] = [point(old[0], next[0], shift), point(old[1], next[1], shift)];
      const shrink = 0.21 * Math.sin(shift * Math.PI);
      const ends: [Point, Point] = [point(...moving, shrink), point(...moving, 1 - shrink)];
      segment(...ends, green, 5.2);
      segment(...ends, ink, 5.2, i === 0 ? 0 : ease(t, 3.13, 3.73));
    }
  }

  function esterification(t: number) {
    // Ethanoic acid + methanol. Track each O and the two travelling protons.
    const bind = ease(t, 0.69, 1.37),
      addition = ease(t, 2.25, 3.27);
    const proton = ease(t, 3.71, 4.83),
      loss = ease(t, 5.69, 6.77),
      free = ease(t, 7.55, 8.35);
    const acid = bind * (1 - free),
      tetra = addition * (1 - loss);
    const c: Point = [235, 162],
      top: Point = [235, 63],
      me = point([145, 214], [135, 162], tetra);
    const hCatalyst = point([413, 40], [293, 33], acid);
    const waterO = point(point([326, 214], [235, 266], addition), [468, 259], loss);
    const originalH = polar(waterO, 66, (mix(-30, 150, addition) * tau) / 360);
    const alcO = point(point([433, 106], [341, 162], addition), [326, 214], loss);
    const alcMe = point(point([490, 61], [417, 119], addition), [405, 169], loss);
    const hFrom = point([471, 165], [377, 225], addition);
    const hTo = point([292, 299], [525, 292], loss);
    const transferredH = offset(
      point(hFrom, hTo, proton),
      22 * Math.sin((proton * tau) / 2),
      20 * Math.sin((proton * tau) / 2),
    );
    const size = 36;
    const side = 7 * (1 - tetra);
    bond(c, me, 18, 18);
    bond(offset(c, -side, 0), offset(top, -side, 0), 20, 20, 1, ink);
    bond(offset(c, side + 1, 0), offset(top, side + 1, 0), 20, 20, 1 - tetra, ink);
    bond(c, waterO, 18, 20, 1 - ease(t, 5.68, 6.12));
    bond(waterO, originalH, 19, 18);
    bond(top, hCatalyst, 20, 17, ease(acid, 0.63, 1), ink, 3.6);
    bond(alcO, alcMe, 20, 18);
    bond(alcO, transferredH, 19, 18, 1 - ease(proton, 0, 0.19));
    bond(waterO, transferredH, 19, 18, ease(proton, 0.82, 1));
    bond(c, alcO, 19, 20, ease(t, 2.56, 3.18));
    bond(c, alcO, 19, 20, ease(t, 2.55, 3.13) * (1 - ease(t, 3.29, 3.68)), green);
    methyl(me, -1, 1, size);
    text(c, "C", size);
    text(top, "O", size, atomGreen);
    text(waterO, "O", size, atomGreen);
    text(originalH, "H", size);
    text(alcO, "O", size, atomGreen);
    methyl(alcMe, 1, 1, size);
    text(transferredH, "H", size);
    text(hCatalyst, "H", size, green);
    text(offset(hCatalyst, 21, -14), "+", 24, green, 1 - ease(acid, 0.7, 1));
    text(offset(top, -23, -16), "+", 26, atomGreen, ease(acid, 0.7, 1) * (1 - tetra));
    text(offset(alcO, -19, -20), "+", 26, atomGreen, addition * (1 - ease(proton, 0, 0.23)));
    text(offset(transferredH, 20, -14), "+", 23, green, ease(proton, 0, 0.23) * (1 - ease(proton, 0.8, 1)));
    text(offset(waterO, 22, -15), "+", 26, atomGreen, ease(proton, 0.8, 1) * (1 - ease(loss, 0, 0.31)));
    // Pair from the carbonyl oxygen to the acid proton.
    const basePair = 1 - ease(t, 0.7, 1.05);
    dot([254, 51], 2.5, atomGreen, basePair);
    dot([258, 58], 2.5, atomGreen, basePair);
    arrow([266, 49], [323, 7], [388, 36], t, 0.02, 0.58, 0.69);
    // Methanol attack and opening of the carbonyl π bond.
    const attack = ease(t, 1.23, 1.61) * (1 - ease(t, 2.22, 2.53));
    dot([409, 103], 2.6, atomGreen, attack);
    dot([411, 112], 2.6, atomGreen, attack);
    arrow([402, 107], [313, 77], [257, 145], t, 1.39, 2.1, 2.25);
    arrow([244, 114], [282, 101], [253, 78], t, 1.39, 2.1, 2.25);
    // Solvent-assisted transfer is condensed into one visible proton handoff.
    const hand = ease(t, 3.48, 3.7) * (1 - ease(t, 4.79, 5.02));
    path("M368 250 Q353 284 310 287", green, 2.2, hand * 0.65, "none", "3 8");
    // Re-form C=O as water departs.
    const pair = ease(t, 4.79, 5.05) * (1 - ease(t, 5.7, 6));
    dot([213, 70], 2.6, atomGreen, pair);
    dot([217, 77], 2.6, atomGreen, pair);
    arrow([210, 79], [169, 113], [222, 119], t, 4.91, 5.55, 5.69);
    arrow([235, 211], [187, 225], [216, 254], t, 4.91, 5.55, 5.69);
    arrow([264, 47], [247, 6], [238, 39], t, 6.86, 7.41, 7.55);
    text([412, 232], "+", 28, "#888", ease(t, 6.48, 6.97));
  }

  function chlorination(t: number) {
    const split = ease(t, 0.97, 1.79),
      abstract = ease(t, 2.83, 3.52);
    const exchange = ease(t, 3.83, 4.65),
      capture = ease(t, 5.55, 6.24);
    const end = ease(t, 6.65, 7.47),
      combine = ease(t, 8.21, 8.93);
    const y = 174,
      atom = 44;
    // One chlorine radical is set aside, then meets a chain carrier at termination.
    const drift = ease(t, 1.25, 1.93);
    const left = point(point([224, y], [89, y - 86 * drift], split), [171, y], end);
    left[0] = mix(left[0], 224, combine);
    const right = point([336, y], [430, y], split);
    const methane = ease(t, 1.42, 1.98),
      first = 1 - exchange;
    const c: Point = [136, y + 100 * end + 92 * (1 - methane)];
    const h: Point = [mix(257, 328, abstract), y - 105 * exchange + 92 * (1 - methane)];
    const cl: Point = [right[0], y - 105 * exchange];
    const radical = 1 - ease(t, 1.55, 1.97) + end;
    const photon = 1 - ease(t, 0.77, 1) + ease(t, 8.99, 9.2);
    const travel = t > 8.9 ? 0 : ease(t, 0, 0.94);
    let wave = "";
    for (let i = 0; i <= 60; i++) {
      const w = i / 60,
        p = point([340, 40], [280, 159], travel * 0.58 + 0.42 * w);
      const displacement = Math.sin(w * Math.PI * 5) * 6;
      wave += (i ? "L" : "M") + xy(offset(p, displacement, displacement * 0.5));
    }
    path(wave, "#12664c", 3.4, photon);
    text([376, 46], "hν", 35, "#09583e", photon, true);
    path("M281 123v15M300 129l-8 14m20 0-13 8", "#12664c", 3.4, Math.sin(Math.PI * ease(t, 0.77, 1.36)));
    bond(left, right, 28, 28, 1 - ease(t, 0.92, 1.24));
    text(left, "Cl", atom, atomGreen, radical);
    dot(
      offset(left, 31, 0),
      4.7,
      green,
      ease(t, 0.94, 1.19) * (1 - ease(t, 1.58, 1.97)) + end * (1 - combine),
    );
    arrow([278, y], [266, 121], [236, 150], t, 0.32, 0.85, 1.02, 1);
    arrow([282, y], [294, 227], [325, 198], t, 0.32, 0.85, 1.02, 1);
    // Propagation 1. A C–H electron remains on carbon while the other pairs with Cl•.
    methyl(c, -1, methane * (1 - end), atom);
    text(h, "H", atom, ink, methane * first);
    text(cl, "Cl", atom, atomGreen, first);
    bond(c, h, 22, 23, methane * (1 - ease(abstract, 0, 0.52)));
    bond(h, cl, 22, 29, ease(abstract, 0.33, 1) * first);
    dot(offset(cl, -32, 0), 4.7, green, ease(t, 0.94, 1.19) * (1 - abstract));
    dot(offset(c, 26, 0), 4.7, green, abstract * (1 - capture));
    arrow([192, y], [166, 229], [143, 201], t, 2.0, 2.69, 2.85, 1);
    arrow([198, y], [252, 78], [339, 160], t, 2.0, 2.69, 2.85, -1);
    arrow([399, 165], [381, 119], [348, 160], t, 2.0, 2.69, 2.85, 1);
    // Propagation 2. The methyl radical consumes another chlorine molecule.
    const near: Point = [mix(298, 244, capture), y + 100 * end + 83 * (1 - exchange)];
    const far: Point = [mix(mix(430, 389, end), 336, combine), y + 83 * (1 - exchange)];
    bond(near, far, 29, 29, exchange * (1 - ease(capture, 0, 0.56)));
    bond(c, near, 22, 29, ease(capture, 0.28, 1) * (1 - end));
    text(near, "Cl", atom, atomGreen, exchange * (1 - end));
    text(far, "Cl", atom, atomGreen, exchange);
    dot(offset(far, -32, 0), 4.7, green, capture * (1 - combine));
    arrow([163, 165], [190, 119], [213, 160], t, 4.71, 5.4, 5.57, -1);
    arrow([359, y], [305, 78], [222, 160], t, 4.71, 5.4, 5.57, 1);
    arrow([364, y], [388, 227], [422, 201], t, 4.71, 5.4, 5.57, -1);
    // A termination example closes the visual loop with the original Cl₂.
    arrow([202, 165], [234, 112], [275, 162], t, 7.49, 8.1, 8.22, -1);
    arrow([357, 183], [326, 236], [285, 186], t, 7.49, 8.1, 8.22, -1);
    bond(left, far, 28, 28, combine);
  }

  function frame(target: SVGGElement, drawFrame: (t: number) => void, t: number, opacity = 1, dy = 0) {
    scene = target;
    scene.setAttribute("opacity", String(opacity));
    scene.setAttribute("transform", "translate(0 " + dy + ")");
    cursor = 0;
    drawFrame(t);
    while (scene.childElementCount > cursor) scene.lastChild?.remove();
  }

  const painters = { benzene, da: cycloaddition, ester: esterification, chlorine: chlorination };
  return function renderScene({ key, duration, reset }: Animation, seconds: number) {
    const paint = painters[key];
    const resetT = reset ? ease(seconds, duration - reset, duration) : 0;
    frame(primaryScene, paint, seconds, 1 - ease(resetT, 0, 0.62), -16 * resetT);
    if (resetT > 0) frame(nextScene, paint, 0, ease(resetT, 0.38, 1), 16 * (1 - resetT));
    else nextScene.setAttribute("opacity", "0");
  };
}

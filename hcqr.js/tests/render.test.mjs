import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Composer, Viewer, RenderThemeProvider } from "../dist/index.js";
import { bondEndpoints, insetDistance } from "../dist/render/geometry.js";
import { viewerPixelRatio } from "../dist/render/resolution.js";
import { reactionPaths, electronHead } from "../dist/render/arrows.js";

test("Viewer supersamples fractional screens and respects the layer budget", () => {
  for (const dpr of [1, 1.25, 1.5, 2])
    assert.equal(viewerPixelRatio(1050, 191, dpr), 2);
  assert.equal(viewerPixelRatio(1050, 191, 2.5), 3);
  assert.equal(viewerPixelRatio(1050, 191, 4), 3);
  assert.equal(viewerPixelRatio(1050, 191, 2, 1), 1);
  assert.equal(viewerPixelRatio(1920, 1080, 3), 2);
  assert.equal(viewerPixelRatio(3840, 2160, 3), 1);
  assert.equal(viewerPixelRatio(320, 4800, 3, 2), 1);
});

test("theme is shared in a provider and can be overridden independently", () => {
  const html = renderToString(
    createElement(
      RenderThemeProvider,
      { defaultTheme: "publication" },
      createElement(Composer),
      createElement(Viewer, { theme: "kekule" }),
      createElement(Viewer),
    ),
  );
  assert.deepEqual(
    [...html.matchAll(/data-theme="(\w+)"/g)].map((match) => match[1]),
    ["publication", "kekule", "publication"],
  );
  assert.match(renderToString(createElement(Viewer)), /data-theme="ketcher"/);
  assert.equal(globalThis.Kekule, undefined);
});
const a = { x: 0, y: 0 },
  b = { x: 40, y: 0 };
const left = { left: -22, width: 27, top: -6, height: 12 },
  right = { left: 34, width: 19, top: -8, height: 16 };
test("a bond stops at the inward edges of asymmetric H3C and Cl labels", () => {
  const line = bondEndpoints(a, b, left, right);
  assert.deepEqual(line, {
    start: { x: 7, y: 0 },
    end: { x: 32, y: 0 },
    length: 40,
  });
  const reverse = bondEndpoints(b, a, right, left);
  assert.deepEqual(reverse, { start: line.end, end: line.start, length: 40 });
  assert.deepEqual(bondEndpoints(a, b), { start: a, end: b, length: 40 });
});
test("vertical and diagonal bonds use the first box edge they cross", () => {
  assert.deepEqual(bondEndpoints(a, { x: 0, y: -30 }, left).start, {
    x: 0,
    y: -8,
  });
  const { x, y } = bondEndpoints(a, { x: 30, y: 30 }, left).start;
  assert.ok(Math.hypot(x - 7, y - 7) < 1e-10);
});
test("coincident atoms, nonfinite positions and overlapping labels use the native fallback", () => {
  assert.equal(bondEndpoints(a, a), null);
  assert.equal(bondEndpoints(a, { x: NaN, y: 0 }), null);
  assert.equal(bondEndpoints(a, { x: 5, y: 0 }, left), null);
});

test("inset parallel ends at an angle bisector, with a limit on acute corners", () => {
  const p = { x: 0, y: 0 },
    q = { x: 40, y: 0 },
    gap = { x: 0, y: 6 };
  const adjacent = [{ x: -20, y: Math.sqrt(1200) }];
  assert.ok(
    Math.abs(insetDistance(p, q, gap, adjacent, 40) - 6 / Math.sqrt(3)) < 1e-8,
  );
  assert.equal(insetDistance(p, q, gap, [{ x: 0, y: -30 }], 40), 0);
  assert.equal(insetDistance(p, q, gap, [p, q], 40), 0);
  assert.ok(insetDistance(p, q, gap, [{ x: 18, y: 12 }], 6) < 3);
});

test("centred carbonyl strokes meet the two neighbouring single bonds", () => {
  const origin = { x: 0, y: 0 },
    end = { x: 40, y: 0 };
  const others = [
    { x: -20, y: Math.sqrt(1200) },
    { x: -20, y: -Math.sqrt(1200) },
  ];
  for (const y of [-3, 3]) {
    const shift = insetDistance(origin, end, { x: 0, y }, others, 40, true);
    assert.ok(Math.abs(shift + Math.sqrt(3)) < 1e-7);
  }
});

test("reaction arrowheads and rails stay within the KCJ endpoints", () => {
  const a = { x: 0, y: 0 },
    b = { x: 60, y: 0 };
  const paths = (mode) => reactionPaths(mode, a, b, 1);
  assert.deepEqual(paths("normal"), [
    [a, b],
    [{ x: 50, y: -4 }, b, { x: 50, y: 4 }],
  ]);
  assert.deepEqual(paths("reversible"), [
    [
      { x: 0, y: -4 },
      { x: 60, y: -4 },
      { x: 50, y: -9 },
    ],
    [
      { x: 60, y: 4 },
      { x: 0, y: 4 },
      { x: 10, y: 9 },
    ],
  ]);
  const [shaft, left, right] = paths("resonance");
  assert.deepEqual(shaft, [a, b]);
  assert.deepEqual(left, [a, { x: 10, y: -5 }, { x: 10, y: 5 }, a]);
  assert.deepEqual(right, [b, { x: 50, y: 5 }, { x: 50, y: -5 }, b]);
  const [upper, lower] = paths("retrosynthesis");
  assert.deepEqual(upper, [
    { x: 0, y: -4 },
    { x: 50, y: -4 },
    { x: 40, y: -9 },
    b,
  ]);
  assert.deepEqual(lower.at(-1), b);
  for (const mode of ["normal", "reversible", "resonance", "retrosynthesis"]) {
    assert.deepEqual(reactionPaths(mode, b, b, 1), []);
    const tiny = reactionPaths(mode, { x: 1, y: 5 }, { x: 1, y: 2 }, 1);
    assert.ok(tiny.flat().every(({ y }) => y >= 2 && y <= 5));
    // Rotate the whole drawing 90 degrees and render at twice the density.
    assert.deepEqual(
      reactionPaths(mode, { x: 10, y: 20 }, { x: 10, y: 140 }, 2),
      paths(mode).map((path) =>
        path.map(({ x, y }) => ({ x: 10 - 2 * y, y: 20 + 2 * x })),
      ),
    );
  }
});

test("electron heads follow the clipped tangent at any density", () => {
  const arc = {
    coords: [{ x: 0, y: 0 }],
    radius: 20,
    endAngle: 0,
    anticlockwise: false,
  };
  for (const side of [-1, 0, 1]) {
    const head = electronHead(arc, side, 1);
    assert.equal(head.length, side ? 2 : 3);
    assert.deepEqual(head[side ? 0 : 1], { x: 20, y: 0 });
    assert.deepEqual(
      electronHead({ ...arc, radius: 40 }, side, 2),
      head.map(({ x, y }) => ({ x: 2 * x, y: 2 * y })),
    );
  }
  const [tip, wing] = electronHead(arc, 1, 1);
  assert.ok(wing.x > tip.x && wing.y < tip.y);
  const reversed = electronHead({ ...arc, anticlockwise: true }, -1, 1);
  assert.ok(reversed[1].x > tip.x && reversed[1].y > tip.y);
});

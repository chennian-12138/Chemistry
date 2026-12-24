import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Composer, Viewer, VERSION } from "../dist/index.js";
import { prepareDocument, LegacyFields } from "../dist/document.js";
import { parseZoom, nextZoom } from "../dist/viewer-zoom.js";
import { canonicalDocument } from "../dist/kcj-normalize.js";

test("public entry can be imported and server rendered without initializing the browser runtime", () => {
  assert.match(renderToString(createElement(Composer)), /hq-host/);
  assert.match(
    renderToString(createElement(Viewer, { value: "CCC" })),
    /hc-viewer/,
  );
  assert.equal(globalThis.Kekule, undefined);
  assert.equal(
    VERSION,
    JSON.parse(readFileSync("package.json", "utf8")).version,
  );
});
test("native KCJ and glyph targets survive normalization", () => {
  const doc = {
    __type__: "Kekule.ChemDocument",
    defAutoScaleRefLength: 0.8,
    root: {
      children: {
        items: [
          {
            __type__: "Kekule.Glyph.ElectronPushingArrow",
            ctab: {
              nodes: [{ coord2D: { x: 2, y: -4 }, coordStickTarget: "@[1,0]" }],
              connectors: [{ distanceToChord: -2 }],
            },
          },
          {
            __type__: "Kekule.Molecule",
            ctab: {
              nodes: [
                {
                  __type__: "Kekule.Atom",
                  id: "a1",
                  symbol: "R1",
                  attachedMarkers: [{ coord2D: { x: 1, y: 1 } }],
                  charge: 1,
                  chargeAngle: 0,
                },
              ],
            },
          },
        ],
      },
    },
  };
  assert.deepEqual(prepareDocument(JSON.stringify(doc)), doc);
});
test("early HC coordinate conversion runs only once", () => {
  const doc = {
    _ketcherCoordinateSystem: "ketcher-y-down",
    items: [{ coord2D: { x: 1, y: 2 }, distanceToChord: 3, lonePairs: [1.5] }],
  };
  const result = canonicalDocument(doc);
  assert.equal(canonicalDocument(result), result);
  assert.equal(doc.items[0].coord2D.y, 2);
  assert.deepEqual(result.items[0], {
    coord2D: { x: 1, y: -2 },
    distanceToChord: -3,
    lonePairs: [-1.5],
  });
});
test("legacy marker angles become native markers on load", () => {
  const doc = {
    items: [
      {
        ctab: {
          nodes: [
            {
              __type__: "Kekule.Atom",
              charge: 1,
              chargeAngle: 0,
              lonePairs: [Math.PI / 2],
            },
          ],
        },
      },
    ],
  };
  const markers = prepareDocument(JSON.stringify(doc)).items[0].ctab.nodes[0]
    .attachedMarkers;
  assert.equal(markers.length, 2);
  assert.equal(markers[0].electronCount, 2);
  assert.equal(markers[1].__type__, "Kekule.ChemMarker.Charge");
});
test("private fields follow objects across reorder and new objects never inherit stale metadata", () => {
  const first = {},
    second = {};
  let children = [first, second];
  const root = { getChildAt: (i) => children[i] };
  const fields = new LegacyFields(root, {
    items: [
      { text: "A", _ketcherRuns: [1] },
      { text: "B", _ketcherRuns: [2] },
    ],
  });
  const save = (text) =>
    JSON.parse(
      fields.save(
        {
          IO: {
            saveFormatData: () =>
              JSON.stringify({ items: text.map((t) => ({ text: t })) }),
          },
        },
        root,
      ),
    ).items;
  children = [second, {}, first];
  assert.deepEqual(save(["B", "B", "C"]), [
    { text: "B", _ketcherRuns: [2] },
    { text: "B" },
    { text: "C" },
  ]);
});
test("fit and zoom apply the same boundaries to typed and step inputs", () => {
  assert.equal(nextZoom(0.075, 1), 0.2);
  assert.equal(nextZoom(0.9999, -1), 0.9);
  assert.equal(parseZoom("125％"), 1.25);
  assert.equal(parseZoom("500%"), 4);
  assert.equal(parseZoom("-1"), undefined);
});

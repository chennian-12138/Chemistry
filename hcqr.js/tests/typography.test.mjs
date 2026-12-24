import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFontSize } from "../dist/typography.js";
import { LegacyFields } from "../dist/document.js";

test("font input accepts decimal pixels, rejects invalid or extreme values", () => {
  for (const [input, value] of [
    ["4", 4],
    ["14.5", 14.5],
    [" 16 px ", 16],
    ["144", 144],
  ])
    assert.equal(parseFontSize(input), value);
  for (const input of [
    "",
    "0",
    "3.9",
    "149",
    "1e2",
    "15pt",
    "NaN",
    "12.5.2",
    "13px14",
  ])
    assert.equal(parseFontSize(input), undefined);
});
test("block font edits retain other legacy run formatting and undo restores all data", () => {
  const original = {
    __type__: "Kekule.TextBlock",
    id: "t1",
    text: "H2",
    _ketcherRuns: [
      [
        { text: "H", format: 1, size: 12, family: "Arial" },
        { text: "2", format: 32, size: 10, family: "Arial" },
      ],
    ],
  };
  const block = {};
  const fields = new LegacyFields(block, original);
  const value = { text: "H2", id: "t1" };
  const save = () =>
    JSON.parse(
      fields.save(
        { IO: { saveFormatData: () => JSON.stringify(value) } },
        block,
      ),
    )._ketcherRuns;
  value.renderOptions = { fontSize: 18 };
  assert.deepEqual(save()[0][1], { text: "2", format: 32, family: "Arial" });
  value.renderOptions = { fontFamily: "serif" };
  assert.deepEqual(save()[0][0], { text: "H", format: 1, size: 12 });
  delete value.renderOptions;
  assert.deepEqual(save(), original._ketcherRuns);
});

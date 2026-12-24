// Run with Node 22.18+ or 24 against the browser's own RDKit build.
import assert from "node:assert/strict";
import test from "node:test";
import initRDKit from "../public/rdkit/RDKit_minimal.js";
import { matchSmartsLocal } from "../lib/rdkit-wasm.ts";
import { mapNumbers, patternIssue } from "../lib/smarts-generator.ts";

const rdkit = await initRDKit();
globalThis.window = { initRDKitModule: async () => rdkit };
globalThis.fetch = () => {
  throw new Error("Unexpected network request");
};

// Saved templates must keep their original matching behavior.
const local = "[#1:1]-[CX4;+0;z0:2]";
const noHalogens = "[#1:1]-[CX4;+0;z0;!$([CX4].[F,Cl,Br,I]):2]";
const alkane = "[#1:1]-[CX4;+0;R0;!$([CX4].[!#1;!C,!X4,!+0,R]):2]";

test("whole-substrate exclusions differ from local C–H constraints", async () => {
  const patterns = ["[H:1][C:2]", local, noHalogens, alkane];
  for (const [smiles, expected] of [
    ["C", [4, 4, 4, 4]],
    ["CCC", [8, 8, 8, 8]],
    ["CC(C)C", [10, 10, 10, 10]],
    ["CCl", [3, 0, 0, 0]],
    ["CCCl", [5, 3, 0, 0]],
    ["CCCCBr", [9, 7, 0, 0]],
    ["CCF", [5, 3, 0, 0]],
    ["CCI", [5, 3, 0, 0]],
    ["CCO", [5, 3, 3, 0]],
    ["CC=C", [6, 3, 3, 0]],
    ["C1CCCCC1", [12, 12, 12, 0]],
    ["Cc1ccccc1", [3, 3, 3, 0]],
    ["CC.[Cl-]", [6, 6, 0, 0]],
  ]) {
    const counts = await Promise.all(
      patterns.map(async (q) => (await matchSmartsLocal(q, smiles)).matchCount),
    );
    assert.deepEqual(counts, expected, smiles);
  }
  assert.deepEqual((await matchSmartsLocal(local, "CCCl")).atomIndices, [0]);
});

test("H counts select the intended carbons even with expanded hydrogens", async () => {
  for (const [h, expected] of [
    ["3", [0, 2, 4]],
    ["2", [3]],
    ["1", [1]],
  ]) {
    const q = alkane.replace(":2]", `;H${h}:2]`);
    assert.deepEqual((await matchSmartsLocal(q, "CC(C)CC")).atomIndices, expected);
  }
});

test("map validation checks same-side conflicts and skips nested predicates", () => {
  const used = mapNumbers("[#6:1](-[#8:3])=[O:5]");
  assert.match(patternIssue("[C:2]-[O:2]", used), /映射号 2/);
  assert.match(patternIssue("[C:3]", used), /映射号 3/);
  assert.match(patternIssue("[C:0]", used), /正整数/);
  assert.match(patternIssue("C.O", used), /分行/);
  assert.deepEqual(mapNumbers("[C;$([C:7].[O:8]):4]-[N:9]"), ["4", "9"]);
  assert.equal(patternIssue("[#1:2]-[C:4]", used), null);
});

test("large polyhalogenated targets exceed RDKit's recursive pair limit", async () => {
  const large = "C".repeat(40) + "C(F)(Cl)".repeat(20) + "I";
  for (const pattern of [alkane, noHalogens]) {
    for (const query of [pattern, pattern.replace(":2]", ";H2:2]")]) {
      assert.equal((await matchSmartsLocal(query, large)).matched, false);
    }
  }
  assert.equal((await matchSmartsLocal(local, large)).matched, true);
});

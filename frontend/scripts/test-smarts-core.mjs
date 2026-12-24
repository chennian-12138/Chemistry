import assert from "node:assert/strict";
import test from "node:test";
import initRDKit from "../public/rdkit/RDKit_minimal.js";
import { matchSmartsLocal } from "../lib/rdkit-wasm.ts";
import {
  assignMaps,
  buildCoreSmarts,
  checkMappedAtoms,
  extractCore,
  fillMaps,
  queryAtoms,
} from "../lib/smarts-core.ts";
import { mapNumbers, patternIssue } from "../lib/smarts-generator.ts";

const rdkit = await initRDKit();
globalThis.window = { initRDKitModule: async () => rdkit };
const empty = { used: [], previous: [], opposite: [] };
const rule = (element, exclude = false, bond = "~") => ({ element, exclude, bond });

function pair(other, rules, anyPositive = false, bond = "-") {
  return buildCoreSmarts({
    template: "[C:1]" + bond + "[" + (other === "H" ? "#1" : other) + ":2]",
    sites: [
      { id: 7, element: "C", map: "5", rules, anyPositive },
      { id: 22, element: other, map: "3", rules: [] },
    ],
    bonds: [{ a: 22, b: 7, bond }],
  });
}

async function counts(smarts, smiles) {
  return Promise.all(smiles.map(async (s) => (await matchSmartsLocal(smarts, s)).matchCount));
}

test("core selection uses snapshot IDs and ignores boundary bond midpoints", async () => {
  const atoms = [3, 7, 19].map((id, i) => ({
    id, element: ["C", "O", "Cl"][i], map: i === 1 ? "12" : "", x: i, y: 0,
  }));
  const bonds = [{ a: 3, b: 7, bond: "-" }, { a: 3, b: 19, bond: "-" }];
  function block(smiles) {
    const mol = rdkit.get_mol(smiles);
    try { return mol.get_molblock(); } finally { mol.delete(); }
  }
  const snapshot = {
    atoms, bonds, molfile: block("C(O)Cl"),
    fragment(ids) {
      assert.deepEqual(ids, [3, 7]);
      return block("[CH3:1][OH:2]");
    },
  };
  const editor = { getSnapshot: async () => snapshot };
  const context = { ...empty, used: ["1", "2"] };
  for (const [selectedAtoms, selectedBonds] of [[[7, 3], [0, 1]], [[], [0]]]) {
    Object.assign(snapshot, {selectedAtoms, selectedBonds});
    const core = await extractCore(editor, rdkit, context, false);
    assert.equal(buildCoreSmarts(core), "[C:3]-[O:12]");
    assert.equal(atoms[0].map, "");
  }
  Object.assign(snapshot, {selectedAtoms:[], selectedBonds:[]});
  await assert.rejects(extractCore(editor, rdkit, context, false), /框选/);
});

test("manual completion maps all outer atoms, including bare atoms and rings", () => {
  const source = "[C;$(*~[O,N]):7](-Cl)c1ccccc1";
  const out = fillMaps(rdkit, source, { ...empty, used: ["1", "2"] });
  assert.equal(out, "[C;$(*~[O,N]):7](-[Cl:3])[c:4]1[c:5][c:6][c:8][c:9][c:10]1");
  assert.equal(patternIssue(out, ["1", "2"]), null);
  assert.deepEqual(
    mapNumbers(out),
    queryAtoms(rdkit, out).map((a) => a.map),
  );
  assert.equal(fillMaps(rdkit, "[H][C:1]", empty), "[H:2][C:1]");
});

test("atom identity outranks traversal order, explicit maps are reserved first", () => {
  const opposite = queryAtoms(rdkit, "[C:8](-[Cl:5])-[O:2]");
  assert.equal(fillMaps(rdkit, "O=CCl", { ...empty, opposite }), "[O:2]=[C:8][Cl:5]");
  assert.deepEqual(
    assignMaps(queryAtoms(rdkit, "CC[O:2]"), {
      used: ["1"],
      opposite,
      previous: queryAtoms(rdkit, "[C:14]"),
    }),
    ["14", "8", "2"],
  );
});

test("map checks handle partial aromatic cores, query lists and cross-side mismatches", () => {
  const aromatic = "[nH:2]:[c:1]";
  assert.deepEqual(queryAtoms(rdkit, aromatic), [
    { element: "N", map: "2" },
    { element: "C", map: "1" },
  ]);
  assert.equal(fillMaps(rdkit, "[!#6:4]c", empty), "[!#6:4][c:1]");
  checkMappedAtoms(rdkit, "[C;$(*~[O,N]):1]-[N:2]", [aromatic]);
  checkMappedAtoms(rdkit, "[N:1]", ["[C,N:1]"]);
  assert.throws(() => checkMappedAtoms(rdkit, "[N:1]", [aromatic]), /元素/);
  assert.throws(() => checkMappedAtoms(rdkit, "[C;$(*~[O:1])]-[N:2]", []), /缺少映射号/);
});

test("no negative rule leaves other substituents free, exclusions apply only to that site", async () => {
  const examples = ["CCC", "CCl", "CCCl", "CCO", "CC(O)Cl", "CC(O)CCl"];
  assert.equal(pair("H", []), "[C:5]-[#1:3]");
  assert.deepEqual(await counts(pair("H", []), examples), [8, 3, 5, 5, 4, 6]);
  assert.deepEqual(await counts(pair("H", [rule("卤素", true)]), examples), [8, 0, 3, 5, 3, 4]);
  assert.deepEqual(await counts(pair("H", [rule("O")]), examples), [0, 0, 0, 2, 1, 1]);
  assert.deepEqual(await counts(pair("H", [rule("O"), rule("Cl", true)]), examples), [0, 0, 0, 2, 0, 1]);
});

test("the core's own neighbors never satisfy or violate external rules", async () => {
  const examples = ["CO", "OCO", "OC=O"];
  assert.deepEqual(await counts(pair("O", [rule("O")]), examples), [0, 2, 1]);
  assert.deepEqual(await counts(pair("O", [rule("O", true)]), examples), [1, 0, 0]);
  assert.deepEqual(await counts(pair("O", [rule("O", false, "=")]), examples), [0, 0, 1]);
  assert.deepEqual(await counts(pair("O", [rule("杂原子", true)]), ["CO", "OCCl", "OCN"]), [1, 0, 0]);
  assert.deepEqual(await counts(pair("H", [rule("H")]), ["C", "ClC(Cl)Cl"]), [4, 0]);
  assert.deepEqual(await counts(pair("H", [rule("H", true)]), ["C", "ClC(Cl)Cl"]), [0, 1]);
});

test("AND/OR apply to positive requirements, exclusions apply to every alternative", async () => {
  const rules = [rule("O"), rule("N"), rule("Cl", true)];
  const examples = ["CO", "CN", "OCN", "OCCl", "NCCl", "C"];
  assert.deepEqual(await counts(pair("H", rules), examples), [0, 0, 2, 0, 0, 0]);
  assert.deepEqual(await counts(pair("H", rules, true), examples), [3, 3, 2, 0, 0, 0]);
});

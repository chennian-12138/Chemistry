// Run with Node 22.18+ or 24. Use exactly the assets served to the browser.
import assert from "node:assert/strict";
import test from "node:test";
import initRDKit from "../public/rdkit/RDKit_minimal.js";
import { matchSmartsLocal } from "../lib/rdkit-wasm.ts";

const rdkit = await initRDKit();
globalThis.window = { initRDKitModule: async () => rdkit };
globalThis.fetch = () => { throw new Error("Unexpected network request"); };

function block(smiles, v3000 = false) {
  const mol = rdkit.get_mol(smiles, JSON.stringify({ removeHs: false }));
  try {
    return v3000 ? mol.get_v3Kmolblock() : mol.get_molblock();
  } finally {
    mol.delete();
  }
}

test("implicit H counts, degree, graph H and nested SMARTS", async () => {
  const ethanol = block("CCO");
  for (const q of ["[O;h1]", "[O;D1]", "[O;H1]", "[O][#1]", "[$([O][H])]"]) {
    assert.deepEqual((await matchSmartsLocal(q, ethanol)).atomIndices, [2], q);
  }
  assert.equal((await matchSmartsLocal("[O;H0]", ethanol)).matched, false);
  assert.deepEqual(await matchSmartsLocal("[H:2][CX4:1]", block("CCC")), {
    matched: true, matchCount: 8, atomIndices: [0, 1, 2],
  });
});

test("highlight indices refer to the original drawing", async () => {
  const drawn = block("[H]OC");
  assert.deepEqual((await matchSmartsLocal("[O][H]", drawn)).atomIndices, [0, 1]);
  assert.deepEqual((await matchSmartsLocal("[O;D1]", drawn)).atomIndices, [1]);
  assert.deepEqual((await matchSmartsLocal("[C]", block("[H]O[2H].C"))).atomIndices, [3]);
});

test("MDL H count survives both formats without losing charge", async () => {
  const lines = block("[NH2-]").split("\n");
  lines[4] = lines[4].slice(0, 42) + "  3" + lines[4].slice(45);
  const v3000 = block("[NH2-]", true).replace("CHG=-1", "CHG=-1 HCOUNT=2");
  for (const mol of [lines.join("\n"), v3000]) {
    assert.equal((await matchSmartsLocal("[N-;H2]", mol)).matched, true);
    assert.equal((await matchSmartsLocal("[N-;H0]", mol)).matched, false);
  }
});

test("stereochemistry and invalid queries", async () => {
  const mol = block("F[C@H](Cl)Br");
  assert.equal((await matchSmartsLocal("F[C@H](Cl)Br", mol)).matched, true);
  assert.equal((await matchSmartsLocal("F[C@@H](Cl)Br", mol)).matched, false);
  await assert.rejects(matchSmartsLocal("[O", mol), /SMARTS/);
  await assert.rejects(matchSmartsLocal("C extra", mol), /SMARTS/);
});

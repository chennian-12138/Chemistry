import { test } from "node:test";
import assert from "node:assert/strict";
import native from "../dist/runtime/kekule.min.cjs";
import { parseFormula, formulaLabel } from "../dist/formula.js";
import { exportMolecules, snapshot } from "../dist/chemistry.js";
import { writeRGroups } from "../dist/rgroups.js";
import { LegacyFields, readStructure } from "../dist/document.js";

const K = native.Kekule;
const reload = (mol) => K.IO.loadFormatData(JSON.stringify(mol), "Kekule-JSON");

for (const [input, count, bonds] of [
  ["CH3CH2OH", 3, 2],
  ["AlCl3", 4, 3],
  ["CH2=CH2", 2, 1],
]) {
  test(
    input + " retains its label and exports a separate connection table",
    () => {
      const { molecule } = parseFormula(K, input);
      assert.equal(molecule.renderOptions.expanded, false);
      assert.equal(
        formulaLabel({ ...molecule, formulaText: undefined }),
        input,
      );
      const mol = reload(molecule);
      const before = K.IO.saveFormatData(mol, "Kekule-JSON");
      const [block] = exportMolecules(K, mol, "blocks");
      const copy = K.IO.loadFormatData(block, "mol");
      assert.equal(copy.getNodeCount(), count);
      assert.equal(copy.getConnectorCount(), bonds);
      assert.equal(K.IO.saveFormatData(mol, "Kekule-JSON"), before);
      copy.finalize();
      mol.finalize();
    },
  );
}
test("a composition must not acquire an invented connection table", () => {
  const mol = reload(parseFormula(K, "Fe(NO3)3").molecule);
  assert.equal(mol.getFormula().getText(), "Fe(NO3)3");
  assert.deepEqual(exportMolecules(K, mol, "blocks"), []);
  mol.finalize();
  for (const input of ["", "CH3(", "Xyz", "not a formula"])
    assert.throws(() => parseFormula(K, input));
});
test("selection indices and temporary maps match the MOL atom order", () => {
  const doc = new K.ChemDocument();
  const mol = new K.Molecule();
  for (const symbol of ["C", "C", "O", "Cl"]) {
    const a = new K.Atom(null, symbol);
    a.setCoord2D({ x: mol.getNodeCount(), y: 0 });
    mol.appendNode(a);
  }
  mol.appendBond([0, 1], 1);
  mol.appendBond([1, 2], 1);
  doc.appendChild(mol);
  const editor = {
    getChemObj: () => doc,
    getSelection: () => [
      mol.getNodeAt(2),
      mol.getNodeAt(1),
      mol.getConnectorAt(0),
    ],
  };
  const data = snapshot(K, editor, new LegacyFields());
  assert.deepEqual(data.selectedAtoms, [1, 2]);
  assert.deepEqual(data.selectedBonds, [0]);
  const block = data.fragment([1, 2], []).split("\n");
  assert.deepEqual(
    block
      .slice(4, 6)
      .map((line) => [line.slice(31, 34).trim(), Number(line.slice(60, 63))]),
    [
      ["C", 1],
      ["O", 2],
    ],
  );
  assert.equal(exportMolecules(K, doc, "blocks").length, 2);
  assert.equal(mol.getNodeCount(), 4);
  doc.finalize();
});

for (const format of ["mol", "mol3k"]) {
  test(
    format + " numbered placeholders round-trip without changing normal atoms",
    async () => {
      const mol = new K.Molecule();
      const carbon = new K.Atom(null, "C");
      carbon.setCoord2D({ x: 0, y: 0 });
      mol.appendNode(carbon);
      const labels = ["R1", "R12", "R17", "R32", "R5", "R6", "R7", "R8", "R9"];
      for (const [i, abbr] of labels.entries()) {
        const group = new K.RGroup();
        group.setAbbr(abbr);
        group.setCoord2D({ x: 1 + i, y: 1 });
        mol.appendNode(group);
      }
      const encoded = writeRGroups(K, mol, K.IO.saveFormatData(mol, format));
      const { object: copy } = await readStructure(K, encoded);
      assert.equal(copy.getNodeAt(0).getSymbol(), "C");
      assert.deepEqual(
        copy
          .getNodes()
          .slice(1)
          .map((n) => n.getAbbr()),
        labels,
      );
      copy.finalize();
      mol.finalize();
    },
  );
}

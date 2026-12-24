import { test } from "node:test";
import assert from "node:assert/strict";
import native from "../dist/runtime/kekule.min.cjs";
import { quick } from "../dist/ketcher/quick.js";
import { library } from "../dist/ketcher/library.js";

test("Ketcher library templates and quick rings load as native structures", () => {
  const K = native.Kekule;
  assert.equal(library.length, 276);
  assert.equal(quick.length, 8);
  for (const mol of [...quick, ...library.map((row) => row.mol)]) {
    const [name, , , counts] = mol.split("\n");
    const item = new K.Editor.StoredStructFragmentRepositoryItem2D(mol, "mol");
    const structure = item.getStructureFragment();
    assert.equal(structure.getNodeCount(), Number(counts.slice(0, 3)), name);
    assert.equal(
      structure.getConnectorCount(),
      Number(counts.slice(3, 6)),
      name,
    );
    item.finalize();
  }
});

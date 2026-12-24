import unittest

from rdkit import Chem

from rdkit_utils import (
    find_smart_pattern_in_kekule_json,
    match_smarts_batch,
    mol_block_to_smiles,
    predict_products_of_reaction_smiles,
)


def mol_block(smiles, *, v3000=False):
    return Chem.MolToMolBlock(Chem.MolFromSmiles(smiles), forceV3000=v3000)


def product_smiles(result):
    return [
        [Chem.MolToSmiles(Chem.MolFromMolBlock(block)) for block in products]
        for products in result["productSets"]
    ]


class SmartsMatchingTests(unittest.TestCase):
    def test_batch_search_reports_the_invalid_drawing(self):
        with self.assertRaisesRegex(ValueError, "第 2 个分子无效"):
            match_smarts_batch(["[C]"], [mol_block("CCC"), "invalid"], strict_drawings=True)

    def test_hydrogen_counts_and_degree_use_the_implicit_graph(self):
        ethanol = mol_block("CCO")
        queries = ["[O;h1]", "[O;D1]", "[O;H1]", "[O][#1]", "[$([O][H])]", "[O;H0]", "[O"]
        self.assertEqual(
            match_smarts_batch(queries, [ethanol, "invalid"]),
            [[True, False]] * 5 + [[False, False]] * 2,
        )
        for query in queries[:5]:
            result = find_smart_pattern_in_kekule_json(query, ethanol)
            self.assertTrue(result["matched"])
            self.assertEqual(result["atom_indices"], [2])

    def test_drawn_hydrogen_indices_are_preserved(self):
        mol = Chem.AddHs(Chem.MolFromSmiles("CO"))
        mol = Chem.RenumberAtoms(mol, [5, 0, 1, 2, 3, 4])
        block = Chem.MolToMolBlock(mol)
        self.assertEqual(find_smart_pattern_in_kekule_json("[O][H]", block)["atom_indices"], [0, 2])
        self.assertEqual(find_smart_pattern_in_kekule_json("[O;D1]", block)["atom_indices"], [2])

    def test_mdl_hydrogen_counts_are_preserved_for_both_versions(self):
        lines = mol_block("[NH2-]").splitlines()
        lines[4] = lines[4][:42] + "  3" + lines[4][45:]
        v2000 = "\n".join(lines) + "\n"
        v3000 = mol_block("[NH2-]", v3000=True).replace("CHG=-1", "CHG=-1 HCOUNT=2")
        for block in [v2000, v3000]:
            with self.subTest(block=block):
                self.assertEqual(mol_block_to_smiles(block), "[NH2-]")
                self.assertTrue(find_smart_pattern_in_kekule_json("[N-;H2]", block)["matched"])
                self.assertFalse(find_smart_pattern_in_kekule_json("[N-;H0]", block)["matched"])

    def test_matching_respects_specified_stereochemistry(self):
        block = mol_block("F[C@H](Cl)Br")
        self.assertTrue(find_smart_pattern_in_kekule_json("F[C@H](Cl)Br", block)["matched"])
        self.assertFalse(find_smart_pattern_in_kekule_json("F[C@@H](Cl)Br", block)["matched"])


class ReactionPredictionTests(unittest.TestCase):
    def test_new_atoms_do_not_inherit_the_canvas_origin(self):
        mol = Chem.MolFromMolBlock(mol_block("CCC"))
        conf = mol.GetConformer()
        for index in range(mol.GetNumAtoms()):
            position = conf.GetAtomPosition(index)
            conf.SetAtomPosition(index, (position.x + 50, position.y + 30, 0))
        result = predict_products_of_reaction_smiles(
            "[H:2][CX4:1]>>[Br:3][C:1].[H:2][Br:4]", [Chem.MolToMolBlock(mol)], mol_blocks=True
        )
        self.assertEqual(len(result["productSets"]), 2)
        for block, _ in result["productSets"]:
            product = Chem.MolFromMolBlock(block)
            draw = product.GetConformer()
            for bond in product.GetBonds():
                start = draw.GetAtomPosition(bond.GetBeginAtomIdx())
                end = draw.GetAtomPosition(bond.GetEndAtomIdx())
                self.assertAlmostEqual((start - end).Length(), 1.5, places=3)

    def test_propane_halogenation_with_fixed_and_agent_supplied_atoms(self):
        nbs = "[N:4]1[C:5](=[O:6])[C:7][C:8][C:9]1(=[O:10])"
        for agent, element, residue, expected in [
            ("", "Br", "[Br:4]", "Br"),
            ("", "Cl", "[Cl:4]", "Cl"),
            ("[Br:3]" + nbs, "Br", nbs, "O=C1CCC(=O)N1"),
        ]:
            smart = f"[H:2][CX4:1]>{agent}>[{element}:3][C:1].[H:2]{residue}"
            for block in (mol_block("CCC"), mol_block("CCC", v3000=True),
                          Chem.MolToMolBlock(Chem.AddHs(Chem.MolFromSmiles("CCC")))):
                with self.subTest(smart=smart):
                    result = predict_products_of_reaction_smiles(smart, [block], mol_blocks=True)
                    self.assertIsNone(result["error"])
                    self.assertEqual(len(result["diagnostics"]), 1)
                    self.assertCountEqual(product_smiles(result), [
                        ["CCC" + element, expected], ["CC(C)" + element, expected],
                    ])

    def test_reagent_is_only_used_when_concrete(self):
        result = predict_products_of_reaction_smiles("[C:1]>[O:2]>[C:1][O:2]", ["C"])
        self.assertEqual(product_smiles(result), [["CO"]])
        self.assertIn("来自试剂", result["diagnostics"][0])

    def test_explicit_product_hydrogen_count_with_reordered_inputs(self):
        smart = "[N-;H2:1].[CH3:2][Br:3]>>[NH2+0:1][C:2]"
        result = predict_products_of_reaction_smiles(
            smart, [mol_block("CBr"), mol_block("[NH2-]", v3000=True)], mol_blocks=True
        )
        self.assertIsNone(result["error"])
        self.assertEqual(product_smiles(result), [["CN"]])

    def test_explicit_hydrogen_templates_and_aromatic_nh(self):
        for smart, smiles, expected in [
            ("[C:1][C:2][#1:3]>>[C:1]=[C:2]", "CC", "C=C"),
            ("[nH:1]1cccc1>>[nH:1]1cccc1", "c1cc[nH]c1", "c1cc[nH]c1"),
            ("[C:1]=[O,N:2]>>[C:1][*:2]", "CC=O", "CCO"),
        ]:
            with self.subTest(smart=smart):
                result = predict_products_of_reaction_smiles(smart, [smiles])
                self.assertIsNone(result["error"])
                self.assertEqual(product_smiles(result), [[expected]])

    def test_mapping_errors_are_reported_before_prediction(self):
        for smart, expected in [
            ("[C:1][O:1]>>[C:1]", "反应物侧的 atom map 1 重复"),
            ("[C:1]>>[C:1].[C:1]", "产物侧的 atom map 1 重复"),
            ("[C:1]>>[C:2]", "atom map 2 在反应物侧不存在"),
            ("[C:1]>[O,N:2]>[C:1][O:2]", "atom map 2 只出现在试剂侧"),
            ("[C:1]>[N:2]>[C:1][O:2]", "试剂与产物中的元素不一致"),
            ("[C:1]>[O:2]>[O:2]", "未关联反应物"),
            ("[C:1]>[O:2].[O:2]>[C:1][O:2]", "多个来源"),
            ("[C:1][O:2]>>[C:1][O:3]", "新编号"),
            ("[C:1]>>[C:1][*:3]", "atom map 3 在反应物侧不存在"),
            ("[C:1]>>[C:1][Br:2].[Br:2]", "atom map 2 在反应物侧不存在"),
            ("[C:1]>>[O:1]", "同一编号对应同一元素"),
            ("[C:1]>>[C:1][Cl,Br]", "无法生成具体结构"),
            ("invalid", "Reaction SMARTS 无效"),
        ]:
            with self.subTest(smart=smart):
                result = predict_products_of_reaction_smiles(smart, ["CO"])
                self.assertEqual(result["productSets"], [])
                self.assertIn(expected, result["error"])

    def test_all_inputs_can_match_something_without_a_full_assignment(self):
        result = predict_products_of_reaction_smiles(
            "[C:1].[C:2].[O:3]>>[C:1][C:2][O:3]", ["C", "O", "O"]
        )
        self.assertEqual(result["unmatchedReactants"], [])
        self.assertIn("一一对应", result["error"])


if __name__ == "__main__":
    unittest.main()

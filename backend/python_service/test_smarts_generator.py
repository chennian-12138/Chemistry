import unittest

from rdkit import Chem

from rdkit_utils import (
    find_smart_pattern_in_kekule_json,
    match_smarts_batch,
    predict_products_of_reaction_smiles,
)


# Existing C-H templates must keep their original matching behavior.
ALKANE = "[#1:1]-[CX4;+0;R0;!$([CX4].[!#1;!C,!X4,!+0,R]):2]"
NO_HALOGENS = "[#1:1]-[CX4;+0;z0;!$([CX4].[F,Cl,Br,I]):2]"
LOCAL = "[#1:1]-[CX4;+0;z0:2]"


def block(smiles):
    return Chem.MolToMolBlock(Chem.MolFromSmiles(smiles))


class GeneratedPatternTests(unittest.TestCase):
    def test_scope_applies_to_one_target(self):
        targets = [block(s) for s in ("CCC", "CCCl", "CCl", "CCO", "C1CCCC1", "CC=C")]
        self.assertEqual(match_smarts_batch([ALKANE, NO_HALOGENS, LOCAL], targets), [
            [True, False, False, False, False, False],
            [True, False, False, True, True, True],
            [True, True, False, True, True, True],
        ])
        self.assertEqual(find_smart_pattern_in_kekule_json(LOCAL, targets[1])["atom_indices"], [0])

    def test_reaction_prediction_respects_scope_and_maps(self):
        reaction = ALKANE + ">>[C:2]-Br.[#1:1]-Br"
        result = predict_products_of_reaction_smiles(reaction, [block("CCC")], mol_blocks=True)
        self.assertIsNone(result["error"])
        self.assertCountEqual(
            [Chem.MolToSmiles(Chem.MolFromMolBlock(products[0])) for products in result["productSets"]],
            ["CCCBr", "CC(C)Br"],
        )
        rejected = predict_products_of_reaction_smiles(reaction, ["CCCl"])
        self.assertEqual(rejected["unmatchedReactants"], [0])

    def test_selected_core_filters_neighbors_and_preserves_the_rest_in_products(self):
        reaction = "[C;$(*~[#6]);!$(*~[#8]):1]-[Cl:2].[O-:3]>>[C:1]-[O+0:3].[Cl-:2]"
        for target, product in [("CCCl", "CCO"), ("CCCCl", "CCCO"), ("CC(O)CCl", "CC(O)CO")]:
            with self.subTest(target=target):
                result = predict_products_of_reaction_smiles(reaction, [target, "[OH-]"])
                self.assertIsNone(result["error"])
                self.assertEqual(
                    [[Chem.MolToSmiles(Chem.MolFromMolBlock(b)) for b in products]
                     for products in result["productSets"]],
                    [[product, "[Cl-]"]],
                )
        for target in ("CCl", "CC(O)Cl"):
            with self.subTest(target=target):
                result = predict_products_of_reaction_smiles(reaction, [target, "[OH-]"])
                self.assertEqual(result["unmatchedReactants"], [0])

    def test_large_target_cannot_bypass_recursive_exclusion(self):
        target = block("C" * 40 + "C(F)(Cl)" * 20 + "I")
        for query in (ALKANE, NO_HALOGENS):
            for pattern in (query, query.replace(":2]", ";H2:2]")):
                with self.subTest(pattern=pattern):
                    self.assertFalse(find_smart_pattern_in_kekule_json(pattern, target)["matched"])
                    self.assertEqual(match_smarts_batch([pattern, LOCAL], [target]), [[False], [True]])
                    result = predict_products_of_reaction_smiles(
                        pattern + ">>[C:2]-Br.[#1:1]-Br", [target], mol_blocks=True,
                    )
                    self.assertEqual(result["unmatchedReactants"], [0])


if __name__ == "__main__":
    unittest.main()

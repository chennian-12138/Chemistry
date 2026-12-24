import unittest
from unittest.mock import MagicMock, patch

import retrosynthesis as retro


def rows(pattern_id, halogen):
    return [
        ("entry", pattern_id, "卤代", "取代", "反应物", "烷烃", "[H:2][CX4:1]"),
        ("entry", pattern_id, "卤代", "取代", "产物", "卤代烷", f"[{halogen}:3][C:1]"),
        ("entry", pattern_id, "卤代", "取代", "产物", "副产物", f"[H:2][{halogen}:4]"),
    ]


class RetrosynthesisTests(unittest.TestCase):
    def test_alternatives_are_independent_and_byproducts_are_not_targets(self):
        templates = retro._compile_templates(rows("a", "Cl") + rows("b", "Br"))
        self.assertEqual(len(templates), 2)
        with patch.object(retro, "_load_templates", return_value=templates):
            for smiles, expected in [("CC(Cl)C", "a"), ("CCCBr", "b")]:
                with self.subTest(smiles=smiles):
                    result = retro.expand_one(smiles)
                    self.assertEqual(result["count"], 1)
                    option = result["precursorSets"][0]
                    self.assertEqual(option["precursors"], ["CCC"])
                    self.assertEqual(option["templateId"], expected)
                    self.assertEqual(option["reactionId"], "entry")
            self.assertEqual(retro.expand_one("Br")["count"], 0)

    def test_do_not_infer_a_split_skeleton_from_one_fragment(self):
        self.assertIsNone(retro._build_retro_smarts(
            "其他", ["[C:1][O:2]"], ["[C:1]", "[O:2]"]
        ))
        self.assertEqual(retro._build_retro_smarts(
            "template", ["[C:1][O:2]"], ["[C:1]", "[O:2]"]
        ), "[C:1][O:2]>>[C:1].[O:2]")

    def test_route_search_uses_hydrogen_and_stereo_rules(self):
        candidates = [{"id": "one", "smiles": "F[C@H](Cl)Br"}]
        for query in ("[H][CX4]", "[C;D3]", "F[C@H](Cl)Br"):
            self.assertEqual(retro.match_molecules(query, "substructure", candidates), ["one"])
        self.assertEqual(retro.match_molecules("F[C@@H](Cl)Br", "substructure", candidates), [])

    def test_cache_rechecks_revision_and_retries_after_read_failure(self):
        connection = MagicMock()
        cursor = connection.__enter__.return_value.cursor.return_value.__enter__.return_value
        cursor.fetchone.side_effect = [RuntimeError("offline"), (1, 10), (1, 10), (1, 11)]
        cursor.fetchall.side_effect = [rows("a", "Cl"), rows("b", "Br")]
        with (patch.object(retro, "get_conn", return_value=connection),
              patch.multiple(retro, _templates=None, _revision=None, _next_check=0.0),
              patch.object(retro.time, "monotonic", return_value=1.0) as now):
            with self.assertRaises(RuntimeError):
                retro.template_count()
            self.assertEqual(retro.template_count(), 1)
            self.assertEqual(retro._load_templates()[0]["pattern_id"], "a")
            now.return_value += 20
            self.assertEqual(retro._load_templates()[0]["pattern_id"], "a")
            now.return_value += 20
            self.assertEqual(retro._load_templates()[0]["pattern_id"], "b")
            self.assertEqual(cursor.fetchall.call_count, 2)


if __name__ == "__main__":
    unittest.main()

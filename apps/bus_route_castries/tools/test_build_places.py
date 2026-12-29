"""Tests for build_places.py.  Run:  python -I tools/test_build_places.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_places as bp  # noqa: E402


class NameTests(unittest.TestCase):
    def test_split_names(self):
        self.assertEqual(bp.split_names("Paix Bouche/La Croix"), ["Paix Bouche", "La Croix"])

    def test_normalize_apostrophe_and_case(self):
        self.assertEqual(bp.normalize("Bois d\u2019Orange"), "bois dorange")

    def test_normalize_drops_via_note(self):
        self.assertEqual(bp.normalize("Union (via Grande Riviere)"), "union")

    def test_normalize_spelling_alias(self):
        self.assertEqual(bp.normalize("Bisee"), "bisse")


class BuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = bp.build(offline=True)

    def places_named(self, label):
        return [p for p in self.db["places"] if p["label"] == label]

    def test_castries_first_and_on_every_route(self):
        first = self.db["places"][0]
        self.assertEqual(first["label"], "Castries")
        self.assertEqual(first["id"], "s0")
        self.assertEqual(sorted(first["routes"]), sorted(self.db["routes"].keys()))

    def test_babonneau_on_1b(self):
        p = self.places_named("Babonneau")
        self.assertEqual(len(p), 1)
        self.assertIn("1B", p[0]["routes"])
        self.assertIn("1B", p[0]["line"])

    def test_monchy_on_1e(self):
        p = self.places_named("Monchy")
        self.assertEqual(len(p), 1)
        self.assertIn("1E", p[0]["routes"])

    def test_vigie_stop_served_by_1b(self):
        p = self.places_named("Vigie Roundabout")
        self.assertEqual(len(p), 1)
        self.assertEqual(p[0]["stop"], 6)
        self.assertIn("1B", p[0]["routes"])
        self.assertIn("vigie roundabout", p[0]["atoms"])

    def test_fares_for_sample_routes(self):
        self.assertIn("1B", self.db["fares"])
        self.assertIn("1E", self.db["fares"])
        self.assertTrue(self.db["routes"]["1B"]["hasFares"])
        self.assertFalse(self.db["routes"]["5A"]["hasFares"])

    def test_every_route_has_terminal(self):
        for name, r in self.db["routes"].items():
            self.assertIsNotNone(r["terminal"], name)


if __name__ == "__main__":
    unittest.main()

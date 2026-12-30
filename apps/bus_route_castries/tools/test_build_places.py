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

    def test_same_name_far_apart_becomes_two_places(self):
        gr = [p for p in self.db["places"] if "grande riviere" in p["atoms"]]
        north = [p for p in gr if "1D" in p["routes"]]
        east = [p for p in gr if "2B" in p["routes"]]
        self.assertEqual(len(north), 1)
        self.assertEqual(len(east), 1)
        self.assertNotEqual(north[0]["id"], east[0]["id"])
        self.assertNotEqual(north[0]["label"], east[0]["label"])

    def test_all_mapped_routes_with_tables_have_fares(self):
        for r in ["1B", "1D", "1E", "1F", "2A", "2B", "2C", "2H", "3A", "3B", "3C", "3D", "3E", "3F"]:
            self.assertTrue(self.db["routes"][r]["hasFares"], r)

    def test_fares_for_sample_routes(self):
        self.assertIn("1B", self.db["fares"])
        self.assertIn("1E", self.db["fares"])
        self.assertTrue(self.db["routes"]["1B"]["hasFares"])
        self.assertFalse(self.db["routes"]["5A"]["hasFares"])

    def test_line_end_places_are_far_from_castries(self):
        castries = self.db["places"][0]
        for p in self.db["places"]:
            if p["id"].startswith("e:"):
                d = bp.metres(castries["lat"], castries["lng"], p["lat"], p["lng"])
                self.assertGreater(d, 1000, p["label"])  # 5B is a 1.4 km loop

    def test_alias_place_uses_plain_name(self):
        labels = [p["label"] for p in self.db["places"]]
        self.assertIn("Marigot", labels)
        self.assertIn("Odsan", labels)
        self.assertNotIn("Odsan Gap", labels)

    def test_towns_found_near_their_line(self):
        for name, route in [("Canaries", "3E"), ("Anse La Raye", "3D"), ("Micoud", "2H")]:
            p = [q for q in self.db["places"] if q["label"] == name]
            self.assertEqual(len(p), 1, name)
            self.assertIn(route, p[0]["routes"])

    def test_far_fare_places_are_not_in_castries(self):
        # A village that costs EC$2.50 or more from Castries cannot be in town.
        castries = self.db["places"][0]
        for p in self.db["places"]:
            if p["stop"] is not None:
                continue
            for r in p["routes"]:
                for o, d, amounts in self.db["fares"].get(r, []):
                    if (("castries" in o and set(p["atoms"]) & set(d)) or
                            ("castries" in d and set(p["atoms"]) & set(o))) and amounts[0] >= 2.5:
                        dist = bp.metres(castries["lat"], castries["lng"], p["lat"], p["lng"])
                        self.assertGreater(dist, 2000, "%s (%s)" % (p["label"], r))

    def test_no_looked_up_place_in_central_castries(self):
        castries = self.db["places"][0]
        for p in self.db["places"]:
            if p["id"].startswith("a:"):
                d = bp.metres(castries["lat"], castries["lng"], p["lat"], p["lng"])
                self.assertGreater(d, 800, p["label"])

    def osm_stops(self):
        return [p for p in self.db["places"] if p["id"].startswith("o:")]

    def test_osm_bus_stops_are_on_routes(self):
        stops = self.osm_stops()
        self.assertGreater(len(stops), 50)
        ids = {p["id"] for p in self.db["places"]}
        for p in stops:
            self.assertTrue(p["routes"], p["label"])
            for r in p["routes"]:
                if self.db["routes"][r]["hasFares"]:
                    self.assertTrue(p["fareAs"][r], "%s on %s" % (p["label"], r))
                    for i in p["fareAs"][r]:
                        self.assertIn(i, ids, "%s on %s" % (p["label"], r))

    def test_bus_stops_on_routes_without_fares_are_kept(self):
        five = [p for p in self.osm_stops() if all(r.startswith("5") for r in p["routes"])]
        self.assertGreater(len(five), 0)

    def test_bus_stops_off_the_mapped_routes_are_shown_only(self):
        extra = self.db["otherStops"]
        self.assertGreater(len(extra), 30)
        for s in extra:
            self.assertEqual(set(s), {"lat", "lng", "label"})

    def test_osm_bus_stops_do_not_double_route_1a_stops(self):
        stops1a = [p for p in self.db["places"] if p["stop"] is not None]
        for p in self.osm_stops():
            for s in stops1a:
                self.assertGreater(bp.metres(p["lat"], p["lng"], s["lat"], s["lng"]), 25, p["label"])

    def test_unnamed_bus_stops_get_a_helpful_name(self):
        for p in self.osm_stops():
            self.assertNotRegex(p["label"].lower(), r"^(bus stop|1a|route [0-9a-z/, ]{1,12})$", p["label"])

    def test_castries_stands_are_left_to_castries(self):
        # Central Castries is one choice, "Castries"; each route's stand is a van icon.
        castries = self.db["places"][0]
        for p in self.osm_stops():
            self.assertGreater(bp.metres(castries["lat"], castries["lng"], p["lat"], p["lng"]), 800, p["label"])

    def test_every_route_has_terminal(self):
        for name, r in self.db["routes"].items():
            self.assertIsNotNone(r["terminal"], name)


if __name__ == "__main__":
    unittest.main()

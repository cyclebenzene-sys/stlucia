"""Build data/route_places.js: the places people can pick in the trip finder.

Places are the 35 route-1A stops plus the place names in the official fare
table (tools/fare_tables.py), located with OpenStreetMap (Nominatim) and kept
only when they lie near their route line. Geocodes are cached in
tools/geocode-cache.json so the site never calls an outside service.

Usage (from apps/bus_route_castries):
    python -I tools/build_places.py            # fetch missing geocodes, write data
    python -I tools/build_places.py --offline  # use the cache only
    python -I tools/build_places.py --refresh-stops  # download bus stops again

Bus stops come from OpenStreetMap (c) OpenStreetMap contributors, ODbL, saved
in tools/osm-bus-stops.json.
"""
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from fare_tables import FARE_TABLES  # noqa: E402

CACHE_FILE = os.path.join(HERE, "geocode-cache.json")
OSM_STOPS_FILE = os.path.join(HERE, "osm-bus-stops.json")
OSM_STOP_ROUTE_M = 50   # an OpenStreetMap bus stop this close to a line serves it
OSM_SAME_STOP_M = 25    # closer than this to a kept stop: the same stop
OUT_FILE = os.path.join(APP, "data", "route_places.js")
MAX_OFF_ROUTE_M = 1500
STOP_ROUTE_M = 40
SAME_PLACE_M = 3000
CASTRIES_AVOID_M = 800
USER_AGENT = "saint-lucia-bus-map-build/0.1"

ALIASES = {
    "bisee": "bisse",
    "barre d lisle": "barre de lisle",
    "barre dlisle": "barre de lisle",
    "belaire": "belair",
    "quarter chemin": "quatre chemin",
    "dennery villege": "dennery village",
    "vieu fort": "vieux fort",
    "vieux fort town": "vieux fort",
    "dennery": "dennery village",
    "odsan gap": "odsan",
    "coolie town community": "coolie town",
    "marigot community": "marigot",
    "roseau community": "roseau",
    "massacre community": "massacre",
    "bouton community": "bouton",
    "au tabor heights": "au tabor",
    "desruisseaux junction": "desruisseaux",
}
# Spelling fixes for route destinations taken from the map data.
DEST_FIX = {"Gros-Islet": "Gros Islet", "Dennery Villege": "Dennery Village", "Vieu Fort": "Vieux Fort",
            "la Croix Maingot": "La Croix Maingot", "Rock hall": "Rock Hall"}
# Fare-table names that mean a route-1A stop with another name.
MANUAL_MERGE = {"choc": "choc roundabout",
                "castries comprehensive secondary school": "castries comprehensive secondary"}


# ---------- names ----------
def base_name(name):
    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\(via [^)]*\)", "", s, flags=re.I)
    s = s.replace("\u2019", "").replace("'", "").replace(".", "")
    s = re.sub(r"[^A-Za-z0-9()& ]+", " ", s).lower()
    return re.sub(r"\s+", " ", s).strip()


def normalize(name):
    s = base_name(name)
    return ALIASES.get(s, s)


def split_names(cell):
    return [p.strip() for p in cell.split("/") if p.strip()]


def display(name):
    return re.sub(r"\s*\(via [^)]*\)", "", name).strip()


# ---------- data files ----------
def read_text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def load_js_var(path):
    text = read_text(path)
    return json.loads(text[text.index("{"):].rstrip().rstrip(";"))


def stop_table():
    """[(stop id, label, zone)] in route order, read from js/route-query-core.js."""
    text = read_text(os.path.join(APP, "js", "route-query-core.js"))
    rows = re.findall(r"\[(\d+), (?:'([^']*)'|\"([^\"]*)\"), (\d)\]", text)
    return [(int(i), a or b, int(z)) for i, a, b, z in rows]


# ---------- geometry (same rules as the JS core) ----------
def xy(lat, lng, lat0):
    return (lng * 111320 * math.cos(math.radians(lat0)), lat * 110540)


def metres(lat1, lng1, lat2, lng2):
    p, q = xy(lat1, lng1, lat1), xy(lat2, lng2, lat1)
    return math.hypot(p[0] - q[0], p[1] - q[1])


def point_segment_m(lat, lng, a, b):
    p, s, e = xy(lat, lng, lat), xy(a[1], a[0], lat), xy(b[1], b[0], lat)
    dx, dy = e[0] - s[0], e[1] - s[1]
    l2 = dx * dx + dy * dy
    k = 0 if not l2 else max(0, min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l2))
    return math.hypot(p[0] - (s[0] + k * dx), p[1] - (s[1] + k * dy))


def distance_to_line(lat, lng, line):
    return min(point_segment_m(lat, lng, line[i - 1], line[i]) for i in range(1, len(line)))


def nearest_vertex(lat, lng, line):
    return min(range(len(line)), key=lambda i: metres(lat, lng, line[i][1], line[i][0]))


# ---------- geocoding ----------
GENERIC_WORDS = r"\s+(junction|community|heights|gap)$"


def bbox(line, pad=0.015):
    lngs, lats = [c[0] for c in line], [c[1] for c in line]
    return "%.4f,%.4f,%.4f,%.4f" % (min(lngs) - pad, max(lats) + pad, max(lngs) + pad, min(lats) - pad)


def geocode(label, route, line, cache, used, offline, castries):
    """Search near the route only. Falls back to the name without a generic
    last word ("Riviere Mitan Junction" -> "Riviere Mitan"). Returns
    ([lat, lng], approximate) or (None, False).

    Every search result is cached as [lat, lng, class]; the choice is made here:
    - never within CASTRIES_AVOID_M of the Castries stand: every line passes
      through town, where many shops, statues and streets share village names
      (e.g. "Marquis" matched the Marquis de Castries statue);
    - among results near the line, a real place (village, hamlet...) first;
    - then the result nearest the line (a town name also matches its whole
      district, whose centre can be kilometres away)."""
    tries = [label]
    short = re.sub(GENERIC_WORDS, "", label, flags=re.I)
    if short != label:
        tries.append(short)
    for i, q in enumerate(tries):
        key = "%s @ %s ~all" % (q, route)
        if key not in cache:
            if offline:
                continue
            url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({
                "q": q + ", Saint Lucia", "format": "json", "limit": 10, "countrycodes": "lc",
                "viewbox": bbox(line), "bounded": 1})
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=30) as r:
                found = json.load(r)
            time.sleep(1.1)
            cache[key] = [[float(x["lat"]), float(x["lon"]), x.get("class", "")] for x in found]
        used[key] = cache[key]
        cands = [c for c in cache[key] if metres(castries[0], castries[1], c[0], c[1]) > CASTRIES_AVOID_M]
        if not cands:
            continue
        near = [c for c in cands if distance_to_line(c[0], c[1], line) <= MAX_OFF_ROUTE_M]
        pool = [c for c in near if c[2] == "place"] or near or cands
        pick = min(pool, key=lambda c: distance_to_line(c[0], c[1], line))
        return pick[:2], i > 0
    return None, False


# ---------- OpenStreetMap bus stops ----------
OVERPASS = "https://overpass-api.de/api/interpreter"
OVERPASS_QUERY = (
    '[out:json][timeout:90];area["ISO3166-1"="LC"]->.a;('
    'node["highway"="bus_stop"](area.a);node["public_transport"="platform"](area.a);'
    'node["amenity"="bus_station"](area.a);way["amenity"="bus_station"](area.a););out center tags;')


def fetch_osm_stops():
    """Download Saint Lucia's bus stops from OpenStreetMap into OSM_STOPS_FILE."""
    data = urllib.parse.urlencode({"data": OVERPASS_QUERY}).encode()
    req = urllib.request.Request(OVERPASS, data=data, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as r:
        found = json.load(r)["elements"]
    stops = []
    for e in found:
        lat = e.get("lat", e.get("center", {}).get("lat"))
        lng = e.get("lon", e.get("center", {}).get("lon"))
        if lat is not None:
            stops.append({"id": "%s/%d" % (e["type"], e["id"]), "lat": lat, "lng": lng,
                          "name": e.get("tags", {}).get("name", "")})
    stops.sort(key=lambda x: x["id"])
    with open(OSM_STOPS_FILE, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"source": "OpenStreetMap contributors, ODbL", "stops": stops},
                  f, ensure_ascii=False, indent=1)


NOT_A_NAME = r"\b(bus|stops?|shelters?|routes?|stand|station|north|south|bound|[0-9][a-z])\b"


def stop_name(name):
    """The OSM name if it says where the stop is, else "" ("Bus Stop", "1A",
    "Route 1A/1E/1D" say nothing)."""
    rest = re.sub(NOT_A_NAME, " ", name, flags=re.I)
    return name.strip() if len(re.sub(r"[^A-Za-z]", "", rest)) >= 3 else ""


def add_osm_stops(places, route_names, lines, fares, report):
    data = json.loads(read_text(OSM_STOPS_FILE))
    stops1a = [p for p in places if p["stop"] is not None]
    # Places that can lend a fare on each route: 1A stops on 1A, and places
    # named in that route's fare rows elsewhere.
    lenders = {}
    for r in route_names:
        atoms = {a for row in fares.get(r, []) for side in row[:2] for a in side}
        lenders[r] = [p for p in places if r in p["routes"]
                      and (p["stop"] is not None if r == "1A" else bool(atoms & set(p["atoms"])))]
    kept, other = [], []
    for s in data["stops"]:
        lat, lng = s["lat"], s["lng"]
        on = [r for r in route_names if distance_to_line(lat, lng, lines[r]) <= OSM_STOP_ROUTE_M]
        if not on:
            # No route on this map passes: shown on the map only.
            other.append({"lat": lat, "lng": lng, "label": stop_name(s["name"]) or "Bus stop"})
            continue
        if any(metres(lat, lng, p["lat"], p["lng"]) <= OSM_SAME_STOP_M for p in stops1a + kept):
            continue
        # Central Castries is one choice ("Castries"); every route passes its
        # stands, and each route's own stand is already a van icon on the map.
        if metres(lat, lng, places[0]["lat"], places[0]["lng"]) <= CASTRIES_AVOID_M:
            continue
        fare_as = {}
        for r in on:
            if lenders[r]:
                i = nearest_vertex(lat, lng, lines[r])
                ranked = sorted(lenders[r], key=lambda p: abs(nearest_vertex(p["lat"], p["lng"], lines[r]) - i))
                fare_as[r] = [p["id"] for p in ranked[:3]]  # nearest first; the next is tried if one has no fare
        name = stop_name(s["name"])
        if not name:
            near = min((p for p in places if not p["id"].startswith("o:")),
                       key=lambda p: metres(lat, lng, p["lat"], p["lng"]))
            name = "Bus stop near " + near["label"]
        place = {"id": "o:" + s["id"], "label": name, "lat": lat, "lng": lng, "stop": None,
                 "atoms": [], "routes": on, "line": {}, "fareAs": fare_as, "osm": True}
        kept.append(place)
    places.extend(kept)
    report.append("OSM STOPS  %d on the routes, %d off them (map only), of %d"
                  % (len(kept), len(other), len(data["stops"])))
    return other


# ---------- build ----------
def build(offline=False, report=None):
    report = report if report is not None else []
    routes_geo = load_js_var(os.path.join(APP, "data", "castries_busroute_1.js"))["features"]
    terminals = {f["properties"]["ID"]: f["geometry"]["coordinates"]
                 for f in load_js_var(os.path.join(APP, "data", "bus_stop_2.js"))["features"]}
    stop_feats = load_js_var(os.path.join(APP, "data", "1Astop_3.js"))["features"]
    cache = json.loads(read_text(CACHE_FILE)) if os.path.exists(CACHE_FILE) else {}
    used = {}

    lines = {f["properties"]["Name"]: f["geometry"]["coordinates"] for f in routes_geo}
    route_names = [f["properties"]["Name"] for f in routes_geo]
    routes = {}
    for f in routes_geo:
        name, desc = f["properties"]["Name"], f["properties"]["description"]
        dest = re.sub(r"^\s*" + re.escape(name) + r"\s*", "", desc).strip()
        dest = DEST_FIX.get(dest, dest)
        t = terminals.get(name)
        routes[name] = {
            "label": name + " " + dest,
            "dest": dest,
            "hasFares": name == "1A" or name in FARE_TABLES,
            "terminal": [t[1], t[0]] if t else None,
        }

    # 1A stops
    places = []
    by_key = {}
    for sid, label, _zone in stop_table():
        lng, lat = stop_feats[sid]["geometry"]["coordinates"]
        on = ["1A"] + [r for r in route_names if r != "1A"
                       and distance_to_line(lat, lng, lines[r]) <= STOP_ROUTE_M]
        if sid == 0:
            on = list(route_names)  # every minibus leaves from Castries
        place = {"id": "s%d" % sid, "label": label, "lat": lat, "lng": lng, "stop": sid,
                 "atoms": [normalize(label)], "routes": on, "line": {}}
        places.append(place)
        by_key[normalize(label)] = place

    castries_at = (places[0]["lat"], places[0]["lng"])

    # fare-table place names
    fares = {}
    atoms = {}  # key -> {"label", "routes": set}
    for route, rows in FARE_TABLES.items():
        out = []
        for origin, dest, amounts in rows:
            o = [normalize(n) for n in split_names(origin)]
            d = [normalize(n) for n in split_names(dest)]
            out.append([o, d, amounts])
            for cell in (origin, dest):
                for n in split_names(cell):
                    k = normalize(n)
                    atoms.setdefault(k, {"label": display(n), "routes": []})
                    if base_name(n) == k:  # "Marigot" beats "Marigot Community"
                        atoms[k]["label"] = display(n)
                    if route not in atoms[k]["routes"]:
                        atoms[k]["routes"].append(route)
        fares[route] = out

    for key, info in atoms.items():
        target = by_key.get(MANUAL_MERGE.get(key, key))
        if target is not None:  # same place as a 1A stop
            if key not in target["atoms"]:
                target["atoms"].append(key)
            for r in info["routes"]:
                if r not in target["routes"]:
                    target["routes"].append(r)
            continue
        # One name can be two villages (e.g. Grande Riviere on 1D and on 2B):
        # results more than SAME_PLACE_M apart become separate places.
        groups = []  # [{"pos", "approx", "routes"}]
        for r in info["routes"]:
            found, rough = geocode(info["label"], r, lines[r], cache, used, offline, castries_at)
            if found is None:
                report.append("NOT FOUND  %-32s near %s" % (info["label"], r))
                continue
            d = distance_to_line(found[0], found[1], lines[r])
            if d > MAX_OFF_ROUTE_M:
                report.append("TOO FAR    %-32s %5.0f m from %s" % (info["label"], d, r))
                continue
            for g in groups:
                if metres(g["pos"][0], g["pos"][1], found[0], found[1]) <= SAME_PLACE_M:
                    g["routes"].append(r)
                    break
            else:
                groups.append({"pos": found, "approx": rough, "routes": [r]})
        for g in groups:
            if g["approx"]:
                report.append("APPROX     %-32s located by a shorter name" % info["label"])
            split = len(groups) > 1
            place = {"id": "a:" + key + ("@" + g["routes"][0] if split else ""),
                     "label": info["label"] + (" (" + "/".join(g["routes"]) + ")" if split else ""),
                     "lat": g["pos"][0], "lng": g["pos"][1], "stop": None,
                     "atoms": [key], "routes": g["routes"], "line": {}, "approx": g["approx"]}
            places.append(place)
            by_key.setdefault(key, place)

    # routes without a fare table: the end of the line is a place
    castries = places[0]
    for r in route_names:
        if r == "1A":
            continue  # 1A has its own stops
        key = normalize(routes[r]["dest"])
        near = [p for p in places if key in p["atoms"]
                and (r in p["routes"] or distance_to_line(p["lat"], p["lng"], lines[r]) <= MAX_OFF_ROUTE_M)]
        if near:
            if r not in near[0]["routes"]:
                near[0]["routes"].append(r)
            continue
        # Lines run either way and some are loops back to Castries, so the
        # destination is taken as the point of the line farthest from Castries.
        lng, lat = max(lines[r],
                       key=lambda c: metres(castries["lat"], castries["lng"], c[1], c[0]))
        place = {"id": "e:" + r, "label": routes[r]["dest"] + (" (%s)" % r if key in by_key else ""),
                 "lat": lat, "lng": lng, "stop": None, "atoms": [key], "routes": [r], "line": {}}
        places.append(place)
        by_key.setdefault(key, place)

    other_stops = add_osm_stops(places, route_names, lines, fares, report)

    for p in places:
        for r in p["routes"]:
            p["line"][r] = nearest_vertex(p["lat"], p["lng"], lines[r])
        p["routes"].sort(key=route_names.index)

    if not offline:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(used, f, ensure_ascii=False, indent=1, sort_keys=True)

    return {"routes": routes, "places": places, "fares": fares, "otherStops": other_stops}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    offline = "--offline" in sys.argv
    if "--refresh-stops" in sys.argv or not os.path.exists(OSM_STOPS_FILE):
        fetch_osm_stops()
    report = []
    db = build(offline=offline, report=report)
    body = json.dumps(db, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write("// Generated by tools/build_places.py - do not edit by hand.\n")
        f.write("var ROUTE_PLACES = " + body + ";\n")
    print("places: %d (1A stops 35, other %d)" % (len(db["places"]), len(db["places"]) - 35))
    for r in db["routes"]:
        names = [p["label"] for p in db["places"] if r in p["routes"] and p["stop"] is None]
        print("  %-4s %2d  %s" % (r, len(names), ", ".join(names)))
    for line in report:
        print(line)


if __name__ == "__main__":
    main()

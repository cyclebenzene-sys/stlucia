/*
 * Route 1A query logic: stop order, fare zones, fares, nearest stop,
 * routes passing a stop, and the saved home point.
 * No dependencies. Works in the browser (window.RouteQuery) and in Node (tests).
 *
 * Fares: Saint Lucia Statutory Instrument 2022 No. 77, in force 4 July 2022
 * (assets/fare_table.pdf). Fares not listed in that table are estimates.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RouteQuery = api;
})(this, function () {
  'use strict';

  // Stop id = index in data/1Astop_3.js. Order = position along route 1A.
  // Zones follow the fare table areas:
  // 0 Castries | 1 Vigie / Choc Roundabout | 2 Choc Bridge / Marisule / Bois d'Orange
  // 3 Mongiraud / Rodney Bay | 4 Bonne Terre / Gros Islet Town
  var STOP_TABLE = [
    [0, 'Castries', 0],
    [1, 'Serenity Park', 1],
    [2, 'Luclec', 1],
    [3, 'Sab Playing Field', 1],
    [4, 'Camille Henry Memorial School', 1],
    [5, 'Tyre Shop', 1],
    [6, 'Vigie Roundabout', 1],
    [7, 'Monroe College', 1],
    [8, 'Home Depot', 1],
    [9, 'Castries Comprehensive Secondary', 1],
    [10, 'Sunny Acres (for North)', 1],
    [29, 'Sunny Acres (for South)', 1],
    [11, 'Sandals Halcyon Beach', 1],
    [12, 'Choc Beach', 1],
    [13, 'Choc Roundabout', 1],
    [14, "St. James's Club Morgan Bay", 2],
    [15, '360 Auto Ltd', 2],
    [16, 'Marisule', 2],
    [17, 'Corinth', 2],
    [18, 'Liberty Nursing', 2],
    [34, 'Courts (for South)', 2],
    [19, 'Courts (for North)', 2],
    [20, 'Computer World', 2],
    [21, 'CPJ', 2],
    [22, 'S&S', 3],
    [23, 'K&D Investment Inc', 3],
    [24, 'Junction for Monchy', 3],
    [25, 'Rodney Bay', 3],
    [26, 'Rodney Heights', 3],
    [27, 'Aquatic Center', 3],
    [33, 'Bonne Terre Junction', 4],
    [28, 'Rodney Bay Marina', 3],
    [31, 'Rodney Bay Boat Yard', 4],
    [30, 'Pantime Steel Orchestra', 4],
    [32, 'Gros Islet Town', 4]
  ];

  var STOPS = STOP_TABLE.map(function (r) { return { id: r[0], label: r[1], zone: r[2] }; });
  var ZONE_BY_ID = {};
  STOPS.forEach(function (s) { ZONE_BY_ID[s.id] = s.zone; });

  var TICKETS = ['adult', 'secondary', 'primary', 'night'];
  var TICKET_LABELS = {
    adult: 'Adult',
    secondary: 'Secondary student (uniform)',
    primary: 'Primary student / under 10',
    night: 'Night-time'
  };

  // [adult, secondary, primary, night] in EC$, indexed by destination zone.
  var FROM_CASTRIES = {
    1: [1.75, 1.50, 1.25, 2.50],
    2: [2.00, 1.75, 1.25, 3.00],
    3: [2.50, 2.00, 1.50, 3.75],
    4: [2.75, 2.25, 1.50, 4.00]
  };
  var FROM_GROS_ISLET = {
    3: [1.75, 1.50, 1.25, 2.50],
    2: [2.00, 1.75, 1.25, 3.00],
    1: [2.25, 1.75, 1.25, 3.25],
    0: [2.75, 2.25, 1.50, 4.00]
  };

  function fare(fromId, toId, ticket) {
    if (fromId === toId) return null;
    var t = TICKETS.indexOf(ticket);
    if (t < 0) t = 0;
    var a = ZONE_BY_ID[fromId], b = ZONE_BY_ID[toId];
    if (a === undefined || b === undefined) return null;
    var lo = Math.min(a, b), hi = Math.max(a, b);
    if (lo === 0 && hi > 0) return { amount: FROM_CASTRIES[hi][t], official: true };
    if (hi === 4 && lo < 4) return { amount: FROM_GROS_ISLET[lo][t], official: true };
    var gap = Math.max(1, hi - lo);
    return { amount: FROM_CASTRIES[gap][t], official: false };
  }

  // Equirectangular distance in metres; accurate enough at island scale.
  function xy(lat, lng, lat0) {
    return [lng * 111320 * Math.cos(lat0 * Math.PI / 180), lat * 110540];
  }
  function metres(lat1, lng1, lat2, lng2) {
    var p = xy(lat1, lng1, lat1), q = xy(lat2, lng2, lat1);
    return Math.sqrt(Math.pow(p[0] - q[0], 2) + Math.pow(p[1] - q[1], 2));
  }
  function pointSegmentMetres(lat, lng, a, b) {
    // a, b are [lng, lat] GeoJSON positions
    var p = xy(lat, lng, lat), s = xy(a[1], a[0], lat), e = xy(b[1], b[0], lat);
    var dx = e[0] - s[0], dy = e[1] - s[1];
    var len2 = dx * dx + dy * dy;
    var k = len2 ? ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len2 : 0;
    k = Math.max(0, Math.min(1, k));
    var cx = s[0] + k * dx, cy = s[1] + k * dy;
    return Math.sqrt(Math.pow(p[0] - cx, 2) + Math.pow(p[1] - cy, 2));
  }

  function nearestStop(lat, lng, stopFeatures) {
    var best = { id: -1, meters: Infinity };
    stopFeatures.forEach(function (f, i) {
      var c = f.geometry.coordinates;
      var d = metres(lat, lng, c[1], c[0]);
      if (d < best.meters) best = { id: i, meters: d };
    });
    return best;
  }

  function lineParts(geometry) {
    if (geometry.type === 'LineString') return [geometry.coordinates];
    if (geometry.type === 'MultiLineString') return geometry.coordinates;
    return [];
  }

  function routesNearStop(stopFeature, routeFeatures, maxMeters) {
    if (maxMeters === undefined) maxMeters = 40;
    var c = stopFeature.geometry.coordinates, lat = c[1], lng = c[0];
    var found = { '1A': true };
    routeFeatures.forEach(function (f) {
      var name = f.properties && f.properties.Name;
      if (!name || found[name]) return;
      lineParts(f.geometry).some(function (line) {
        for (var i = 1; i < line.length; i++) {
          if (pointSegmentMetres(lat, lng, line[i - 1], line[i]) <= maxMeters) {
            found[name] = true;
            return true;
          }
        }
        return false;
      });
    });
    return Object.keys(found).sort();
  }

  // ---------- all routes (db = ROUTE_PLACES from data/route_places.js) ----------
  function placeById(db, id) {
    for (var i = 0; i < db.places.length; i++) if (db.places[i].id === id) return db.places[i];
    return null;
  }
  function overlaps(list, atoms) {
    for (var i = 0; i < atoms.length; i++) if (list.indexOf(atoms[i]) >= 0) return true;
    return false;
  }
  // When several rows list the same trip, the row naming fewer places is the
  // more specific one, so it wins.
  function tableFare(rows, a, b, t) {
    var best = null, bestSize = Infinity;
    for (var i = 0; i < rows.length; i++) {
      var o = rows[i][0], d = rows[i][1];
      if ((overlaps(o, a) && overlaps(d, b)) || (overlaps(o, b) && overlaps(d, a))) {
        if (o.length + d.length < bestSize) { best = rows[i][2][t]; bestSize = o.length + d.length; }
      }
    }
    return best;
  }
  function castriesFare(rows, place, t) {
    if (place.atoms.indexOf('castries') >= 0) return 0;
    return tableFare(rows, ['castries'], place.atoms, t);
  }

  // Cheapest fare listed for a route (route 1A: the shortest zone trip).
  function cheapestOnRoute(db, route, t) {
    if (route === '1A') return FROM_CASTRIES[1][t];
    var rows = db.fares[route], best = null;
    (rows || []).forEach(function (r) { if (best === null || r[2][t] < best) best = r[2][t]; });
    return best;
  }

  function lenders(db, p, route) {
    var ids = p.fareAs && p.fareAs[route];
    if (!ids) return [p];
    return (Array.isArray(ids) ? ids : [ids]).map(function (id) { return placeById(db, id); })
      .filter(function (x) { return x; });
  }

  function fareOnRoute(db, route, a, b, ticket) {
    var t = TICKETS.indexOf(ticket);
    if (t < 0) t = 0;
    // A bus stop from OpenStreetMap is not in the fare table: it takes the
    // fare of the nearest listed place on this route that has one (fareAs
    // lists them nearest first), always as an estimate.
    var subsA = lenders(db, a, route), subsB = lenders(db, b, route);
    if (subsA[0] !== a || subsB[0] !== b) {
      for (var i = 0; i < subsA.length; i++) {
        for (var j = 0; j < subsB.length; j++) {
          var pa = subsA[i], pb = subsB[j], f;
          if (pa.id === pb.id) {
            var low = cheapestOnRoute(db, route, t);
            f = low === null ? null : { amount: low };
          } else {
            f = fareOnRoute(db, route, pa, pb, ticket);
          }
          if (f) return { amount: f.amount, official: false };
        }
      }
      return null;
    }
    if (route === '1A' && a.stop !== null && a.stop !== undefined && b.stop !== null && b.stop !== undefined) {
      return fare(a.stop, b.stop, ticket);
    }
    var rows = db.fares[route];
    if (!rows) return null;
    var listed = tableFare(rows, a.atoms, b.atoms, t);
    if (listed !== null) return { amount: listed, official: true };
    // Estimate from the dearer "from Castries" fare. Castries itself counts 0,
    // so an estimate needs a real fare for at least one end.
    var est = Math.max(castriesFare(rows, a, t) || 0, castriesFare(rows, b, t) || 0);
    return est > 0 ? { amount: est, official: false } : null;
  }

  // Better leg first: has a fare, official, cheaper, route 1A, route name.
  function betterLeg(x, y) {
    var fx = x.fare, fy = y.fare;
    if (!!fx !== !!fy) return fx ? -1 : 1;
    if (fx && fy) {
      if (fx.official !== fy.official) return fx.official ? -1 : 1;
      if (fx.amount !== fy.amount) return fx.amount - fy.amount;
    }
    if ((x.route === '1A') !== (y.route === '1A')) return x.route === '1A' ? -1 : 1;
    return x.route < y.route ? -1 : x.route > y.route ? 1 : 0;
  }
  function bestLeg(db, routes, a, b, ticket) {
    var legs = routes.map(function (r) {
      return { route: r, fromId: a.id, toId: b.id, fare: fareOnRoute(db, r, a, b, ticket) };
    });
    legs.sort(betterLeg);
    return legs[0] || null;
  }
  function addFares(legs) {
    var amount = 0, official = true;
    for (var i = 0; i < legs.length; i++) {
      if (!legs[i] || !legs[i].fare) return null;
      amount += legs[i].fare.amount;
      official = official && legs[i].fare.official;
    }
    return { amount: Math.round(amount * 100) / 100, official: official };
  }

  function planTrip(db, fromId, toId, ticket) {
    if (fromId === toId) return { error: 'same' };
    var a = placeById(db, fromId), b = placeById(db, toId);
    if (!a || !b) return { error: 'unknown' };
    var shared = a.routes.filter(function (r) { return b.routes.indexOf(r) >= 0; });
    var legs;
    if (shared.length) {
      legs = [bestLeg(db, shared, a, b, ticket)];
    } else {
      var hub = db.places[0]; // Castries
      legs = [bestLeg(db, a.routes, a, hub, ticket), bestLeg(db, b.routes, hub, b, ticket)];
    }
    return { legs: legs, total: addFares(legs), transfer: legs.length > 1 };
  }

  // Lines given in screen pixels ({route: [[x, y], ...]}). Returns the routes
  // passing within tol pixels of p, nearest first: [{route, px}].
  // Route colours, scheme B: a colour family per direction from Castries
  // (1x north: blues, 2x east: greens, 3x south-west: reds/oranges,
  // 5x short trips: purples). Route chips always show the number too.
  var ROUTE_COLOURS = {
    '1A': '#006293', '1B': '#0073b5', '1D': '#2784d5', '1E': '#6394f2', '1F': '#93a4ff',
    '2A': '#426100', '2B': '#34862b', '2C': '#07aa6b', '2H': '#00cca8',
    '3A': '#972430', '3B': '#ab3b2d', '3C': '#be5128', '3D': '#cf6924', '3E': '#dd8123', '3F': '#e99b2a',
    '5A': '#5e3d9e', '5B': '#7b4aaa', '5C': '#9858b3', '5D': '#b566ba', '5E': '#d374c0', '5F': '#f084c4'
  };
  function routeColour(r) { return ROUTE_COLOURS[r] || '#6b7280'; }

  function luminance(hex) {
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  // White or near-black, whichever reads better on the chip colour.
  function chipText(bg) { return contrast(bg, '#ffffff') >= contrast(bg, '#111827') ? '#ffffff' : '#111827'; }

  function routesNearPixel(lines, p, tol) {
    var hits = [];
    Object.keys(lines).forEach(function (route) {
      var pts = lines[route], best = Infinity;
      for (var i = 0; i < pts.length; i++) {
        var a = pts[i], b = pts[i + 1] || pts[i];
        var dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        var k = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
        var d = Math.hypot(p[0] - (a[0] + k * dx), p[1] - (a[1] + k * dy));
        if (d < best) best = d;
      }
      if (best <= tol) hits.push({ route: route, px: Math.round(best * 10) / 10 });
    });
    hits.sort(function (x, y) { return x.px - y.px; });
    return hits;
  }

  var HOME_KEY = 'slbus.home';
  function loadHome(storage) {
    try {
      var v = JSON.parse(storage.getItem(HOME_KEY));
      if (v && typeof v.lat === 'number' && typeof v.lng === 'number' && isFinite(v.lat) && isFinite(v.lng)) {
        return { lat: v.lat, lng: v.lng };
      }
    } catch (e) { /* bad data counts as no home */ }
    return null;
  }
  function saveHome(storage, lat, lng) {
    storage.setItem(HOME_KEY, JSON.stringify({ lat: lat, lng: lng }));
  }
  function clearHome(storage) {
    storage.removeItem(HOME_KEY);
  }

  return {
    STOPS: STOPS,
    TICKETS: TICKETS,
    TICKET_LABELS: TICKET_LABELS,
    fare: fare,
    fareOnRoute: fareOnRoute,
    planTrip: planTrip,
    placeById: placeById,
    routesNearPixel: routesNearPixel,
    routeColour: routeColour,
    chipText: chipText,
    contrast: contrast,
    metres: metres,
    nearestStop: nearestStop,
    routesNearStop: routesNearStop,
    loadHome: loadHome,
    saveHome: saveHome,
    clearHome: clearHome
  };
});

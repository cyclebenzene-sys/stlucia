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
    metres: metres,
    nearestStop: nearestStop,
    routesNearStop: routesNearStop,
    loadHome: loadHome,
    saveHome: saveHome,
    clearHome: clearHome
  };
});

/*
 * Trip finder panel, home point, place popups and map-only pinch zoom.
 * Needs: data/route_places.js (ROUTE_PLACES), js/route-query-core.js (window.RouteQuery)
 * and the page globals created by qgis2web: map, layer_1Astop_3, json_castries_busroute_1.
 */
(function () {
  'use strict';
  var RQ = window.RouteQuery;
  var DB = window.ROUTE_PLACES;
  if (!RQ || !DB || typeof map === 'undefined' || typeof layer_1Astop_3 === 'undefined') return;

  var ROUTE_NAMES = Object.keys(DB.routes);
  var LINES = {};
  json_castries_busroute_1.features.forEach(function (f) { LINES[f.properties.Name] = f.geometry.coordinates; });
  var CASTRIES = DB.places[0].id;
  var GROS_ISLET = 's32';
  var HOME = 'home';
  var storage = (function () {
    try { window.localStorage.setItem('slbus.test', '1'); window.localStorage.removeItem('slbus.test'); return window.localStorage; }
    catch (e) { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; }
  })();

  function place(id) { return RQ.placeById(DB, id); }
  function distanceText(m) {
    return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m';
  }
  function routeTag(r) {
    var bg = RQ.routeColour(r);
    return '<span class="rq-route" style="background:' + bg + ';color:' + RQ.chipText(bg) + '">' + r + '</span>';
  }
  function nearestPlace(lat, lng) {
    var best = null, bestD = Infinity;
    DB.places.forEach(function (p) {
      var d = RQ.metres(lat, lng, p.lat, p.lng);
      if (d < bestD) { bestD = d; best = p; }
    });
    return { place: best, meters: bestD };
  }

  // ---------- panel ----------
  var toggle = document.createElement('button');
  toggle.id = 'rq-toggle';
  toggle.type = 'button';
  toggle.textContent = '🚌 Find a bus';

  var panel = document.createElement('div');
  panel.id = 'rq-panel';
  panel.setAttribute('hidden', '');
  panel.innerHTML =
    '<div class="rq-head"><strong>Find a minibus</strong>' +
    '<button type="button" class="rq-close" aria-label="Close">×</button></div>' +
    '<label>From<select id="rq-from"></select></label>' +
    '<label>To<select id="rq-to"></select></label>' +
    '<label>Ticket<select id="rq-ticket"></select></label>' +
    '<div id="rq-result" aria-live="polite"></div>' +
    '<p class="rq-tip">Tip: long-press the map (right-click on a computer) to set your home.</p>';

  document.body.appendChild(toggle);
  document.body.appendChild(panel);
  // Clicks and scrolls inside the panel must not move the map.
  L.DomEvent.disableClickPropagation(panel);
  L.DomEvent.disableScrollPropagation(panel);
  L.DomEvent.disableClickPropagation(toggle);

  var fromSel = document.getElementById('rq-from');
  var toSel = document.getElementById('rq-to');
  var ticketSel = document.getElementById('rq-ticket');
  var resultBox = document.getElementById('rq-result');

  function option(value, text) {
    var o = document.createElement('option');
    o.value = value; o.textContent = text;
    return o;
  }
  // Castries first, then one group per route.
  function fillPlaces(sel, withHome) {
    var keep = sel.value;
    sel.innerHTML = '';
    if (withHome) sel.appendChild(option(HOME, '🏠 My home'));
    sel.appendChild(option(CASTRIES, DB.places[0].label));
    ROUTE_NAMES.forEach(function (r) {
      var list = DB.places.filter(function (p) {
        return p.id !== CASTRIES && p.routes.indexOf(r) >= 0 && (r === '1A' ? p.stop !== null || p.osm : p.stop === null);
      });
      if (!list.length) return;
      list.sort(function (a, b) { return a.line[r] - b.line[r]; });
      var group = document.createElement('optgroup');
      group.label = DB.routes[r].label;
      list.forEach(function (p) { group.appendChild(option(p.id, (p.osm ? '🚏 ' : '') + p.label)); });
      sel.appendChild(group);
    });
    if (keep && (keep !== HOME || withHome) && (keep === HOME || place(keep))) sel.value = keep;
  }
  RQ.TICKETS.forEach(function (t) { ticketSel.appendChild(option(t, RQ.TICKET_LABELS[t])); });

  function openPanel() { panel.removeAttribute('hidden'); toggle.setAttribute('hidden', ''); }
  function closePanel() { panel.setAttribute('hidden', ''); toggle.removeAttribute('hidden'); }
  toggle.addEventListener('click', openPanel);
  panel.querySelector('.rq-close').addEventListener('click', closePanel);

  // Space the open panel takes up, so the map can keep things out from under it.
  function panelPadding(base) {
    var pad = { topLeft: [base, base], bottomRight: [base, base] };
    if (panel.hasAttribute('hidden')) return pad;
    var r = panel.getBoundingClientRect();
    if (window.innerWidth <= 640) pad.bottomRight = [base, r.height + base];
    else pad.bottomRight = [window.innerWidth - r.left + base, base]; // panel sits on the right
    return pad;
  }

  // ---------- trip drawing ----------
  var tripLayer = L.layerGroup().addTo(map);
  var LEG_COLOURS = ['#1d4ed8', '#7c3aed'];

  function legPath(leg) {
    var line = LINES[leg.route] || [];
    var a = place(leg.fromId).line[leg.route], b = place(leg.toId).line[leg.route];
    return line.slice(Math.min(a, b), Math.max(a, b) + 1).map(function (p) { return [p[1], p[0]]; });
  }
  function dot(latlng, colour) {
    L.circleMarker(latlng, { radius: 8, color: '#fff', weight: 3, fillColor: colour, fillOpacity: 1, interactive: false }).addTo(tripLayer);
  }
  function dashed(a, b, colour) {
    L.polyline([a, b], { color: colour, weight: 3, dashArray: '4 6', interactive: false }).addTo(tripLayer);
  }
  function drawTrip(trip, home) {
    tripLayer.clearLayers();
    var bounds = L.latLngBounds([]);
    trip.legs.forEach(function (leg, i) {
      var colour = LEG_COLOURS[i % LEG_COLOURS.length];
      var path = legPath(leg);
      if (path.length > 1) {
        L.polyline(path, { color: colour, weight: 8, opacity: 0.75, interactive: false }).addTo(tripLayer);
        path.forEach(function (p) { bounds.extend(p); });
      }
      [place(leg.fromId), place(leg.toId)].forEach(function (p) {
        if (p.id !== CASTRIES || !trip.transfer) dot([p.lat, p.lng], colour);
        bounds.extend([p.lat, p.lng]);
      });
    });
    if (trip.transfer) {
      var t1 = DB.routes[trip.legs[0].route].terminal, t2 = DB.routes[trip.legs[1].route].terminal;
      if (t1 && t2) { dot(t1, LEG_COLOURS[0]); dot(t2, LEG_COLOURS[1]); dashed(t1, t2, '#111827'); }
    }
    if (home) {
      var start = place(trip.legs[0].fromId);
      dashed([home.lat, home.lng], [start.lat, start.lng], LEG_COLOURS[0]);
      bounds.extend([home.lat, home.lng]);
    }
    if (!bounds.isValid()) return;
    var pad = panelPadding(40);
    map.fitBounds(bounds, { paddingTopLeft: pad.topLeft, paddingBottomRight: pad.bottomRight });
  }

  // ---------- result ----------
  function fareText(f) {
    if (!f) return '<span class="rq-tag rq-unknown">Fare not listed in the 2022 table</span>';
    return 'EC$' + f.amount.toFixed(2) + ' ' + (f.official
      ? '<span class="rq-tag rq-official">2022 official fare</span>'
      : '<span class="rq-tag rq-estimate">Estimate</span>');
  }

  function update(quiet) {
    var ticket = ticketSel.value;
    var fromId = fromSel.value, toId = toSel.value, home = null, walk = null;
    if (fromId === HOME) {
      home = RQ.loadHome(storage);
      if (!home) { fillPlaces(fromSel, false); return update(quiet); }
      var n = nearestPlace(home.lat, home.lng);
      fromId = n.place.id; walk = n.meters;
    }
    if (!place(fromId)) { fromSel.value = fromId = CASTRIES; }
    if (!place(toId)) { toSel.value = toId = GROS_ISLET; }

    var html = '';
    if (walk !== null) {
      html += '<p>🚶 Walk ' + distanceText(walk) + ' to <b>' + place(fromId).label + '</b></p>';
      if (walk > 1000) html += '<p class="rq-warn">Your home is far from the bus routes on this map.</p>';
    }
    var trip = RQ.planTrip(DB, fromId, toId, ticket);
    if (trip.error) {
      tripLayer.clearLayers();
      resultBox.innerHTML = html + '<p class="rq-warn">Pick two different places.</p>';
      return;
    }
    trip.legs.forEach(function (leg, i) {
      if (i === 1) {
        var t1 = DB.routes[trip.legs[0].route].terminal, t2 = DB.routes[leg.route].terminal;
        var w = t1 && t2 ? RQ.metres(t1[0], t1[1], t2[0], t2[1]) : null;
        html += '<p class="rq-change">🔁 Change in Castries' +
          (w !== null ? ': walk about ' + distanceText(w) + ' to the ' + routeTag(leg.route) + ' stand' : '') + '</p>';
      }
      html += '<div class="rq-leg"><p>Take ' + routeTag(leg.route) + ' from <b>' + place(leg.fromId).label +
        '</b> to <b>' + place(leg.toId).label + '</b></p><p class="rq-legfare">' + fareText(leg.fare) + '</p></div>';
    });
    if (trip.transfer) {
      html += '<p class="rq-fare">Total: ' + (trip.total ? fareText(trip.total) : fareText(null)) + '</p>';
    } else {
      html = html.replace('class="rq-legfare"', 'class="rq-fare"');
    }
    var estimated = trip.legs.some(function (l) { return l.fare && !l.fare.official; });
    if (estimated) html += '<p class="rq-small">“Estimate”: this trip is not listed in the official fare table; the fare is worked out from it.</p>';
    html += '<p class="rq-small">No fixed timetable — wave the bus down at the stop.</p>';
    resultBox.innerHTML = html;
    if (!quiet) drawTrip(trip, home);
  }
  [fromSel, toSel, ticketSel].forEach(function (s) { s.addEventListener('change', function () { update(); }); });

  // ---------- home point ----------
  var homeMarker = null;
  var homeIcon = L.divIcon({ className: 'rq-home-icon', html: '🏠', iconSize: [30, 30], iconAnchor: [15, 15] });

  function showHome() {
    var home = RQ.loadHome(storage);
    if (homeMarker) { map.removeLayer(homeMarker); homeMarker = null; }
    if (home) {
      homeMarker = L.marker([home.lat, home.lng], { icon: homeIcon }).addTo(map)
        .bindPopup('<b>My home</b><br><button type="button" class="rq-btn" data-rq="remove-home">Remove home</button>');
    }
    fillPlaces(fromSel, !!home);
  }

  var lastHomePrompt = 0;
  function promptHome(latlng) {
    var now = Date.now();
    if (now - lastHomePrompt < 800) return; // long-press and contextmenu can both fire
    lastHomePrompt = now;
    L.popup()
      .setLatLng(latlng)
      .setContent('<button type="button" class="rq-btn" data-rq="set-home" data-lat="' + latlng.lat + '" data-lng="' + latlng.lng + '">🏠 Set as my home</button>')
      .openOn(map);
  }
  map.on('contextmenu', function (e) { promptHome(e.latlng); });

  // Leaflet 1.7 does not turn a long press into contextmenu on iPhone, so do it here.
  (function () {
    var timer = null, start = null, fired = false;
    var box = map.getContainer();
    function cancel() { if (timer) { clearTimeout(timer); timer = null; } }
    box.addEventListener('touchstart', function (e) {
      cancel();
      fired = false;
      if (e.touches.length !== 1) return;
      // Holding a button, popup or map control is not a request to set home.
      if (e.target.closest && e.target.closest('.leaflet-popup, .leaflet-control')) return;
      var t = e.touches[0];
      start = { x: t.clientX, y: t.clientY };
      timer = setTimeout(function () {
        timer = null;
        fired = true;
        promptHome(map.mouseEventToLatLng({ clientX: start.x, clientY: start.y }));
      }, 600);
    }, { passive: true });
    box.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (!start || !t || Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10 || e.touches.length > 1) cancel();
    }, { passive: true });
    // After a long press, lifting the finger must not count as a map tap,
    // or the map would close the "Set as my home" popup straight away.
    box.addEventListener('touchend', function (e) {
      cancel();
      if (fired) { fired = false; e.preventDefault(); }
    }, { passive: false });
    box.addEventListener('touchcancel', function () { cancel(); fired = false; }, { passive: true });
  })();

  // ---------- place popups ----------
  function popupHtml(p) {
    return '<div class="rq-stop"><b>' + p.label + '</b>' +
      (p.approx ? '<p class="rq-small">Approximate location</p>' : '') +
      (p.osm ? '<p class="rq-small">🚏 Bus stop (OpenStreetMap) · fare is an estimate</p>' : '') +
      '<p>Routes here: ' + p.routes.map(routeTag).join(' ') + '</p>' +
      '<button type="button" class="rq-btn" data-rq="from" data-id="' + p.id + '">From here</button> ' +
      '<button type="button" class="rq-btn" data-rq="to" data-id="' + p.id + '">To here</button></div>';
  }
  // 1A stops keep their layer; smaller circles leave route labels readable.
  layer_1Astop_3.eachLayer(function (layer) {
    var id = json_1Astop_3.features.indexOf(layer.feature);
    var p = place('s' + id);
    if (!p) return;
    layer.setRadius(6);
    layer.options.bubblingMouseEvents = false; // a stop tap is not a route tap
    layer.bindPopup(popupHtml(p), { maxWidth: 260 });
  });
  // Other places get their own small markers.
  var placeLayer = L.layerGroup().addTo(map);
  DB.places.forEach(function (p) {
    if (p.stop !== null) return;
    var look = p.osm
      ? { radius: 5, color: '#ffffff', weight: 2, fillColor: '#1565c0', fillOpacity: 1 }   // bus stop: blue, like the map's bus icons
      : { radius: 6, color: '#111827', weight: 2, fillColor: '#ffffff', fillOpacity: 1 };  // fare-table place
    look.bubblingMouseEvents = false;
    L.circleMarker([p.lat, p.lng], look).bindPopup(popupHtml(p), { maxWidth: 260 }).addTo(placeLayer);
  });
  // Bus stops no route on this map passes (e.g. route 2I, which has no line here).
  (DB.otherStops || []).forEach(function (s) {
    L.circleMarker([s.lat, s.lng], { radius: 4, color: '#ffffff', weight: 1.5, fillColor: '#78909c', fillOpacity: 1, bubblingMouseEvents: false })
      .bindPopup('<div class="rq-stop"><b>' + s.label + '</b><p class="rq-small">🚏 Bus stop (OpenStreetMap)</p>' +
        '<p>No route on this map passes here.</p></div>', { maxWidth: 240 })
      .addTo(placeLayer);
  });
  map.attributionControl.addAttribution('Bus stops © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');

  // ---------- route taps ----------
  // The route lines are 3 px wide and often run on top of each other, so a
  // tap anywhere near them lists every route there and highlights them.
  var routeHiLayer = L.layerGroup().addTo(map);
  var TAP_PX = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 20 : 12;
  // Each route line wears its own colour (scheme B, see route-query-core.js).
  // The page's own hover code puts a line back with resetStyle(), which uses
  // the layer's style option, so that option gives the route colours too.
  var dimmed = {};
  var baseStyle = layer_castries_busroute_1.options.style;
  layer_castries_busroute_1.options.style = function (f) {
    var st = typeof baseStyle === 'function' ? baseStyle(f) : L.extend({}, baseStyle);
    return L.extend(st || {}, { color: RQ.routeColour(f.properties.Name), weight: 4, opacity: dimmed[f.properties.Name] ? 0.2 : 1 });
  };
  function routeStyle(l, dim) {
    dimmed[l.feature.properties.Name] = dim;
    layer_castries_busroute_1.resetStyle(l);
  }
  layer_castries_busroute_1.eachLayer(function (l) {
    l.unbindPopup();
    routeStyle(l, false);
    // Hover: thicker in the route's own colour (the page's hover turned it yellow).
    l.on('mouseover', function () { l.setStyle({ color: RQ.routeColour(l.feature.properties.Name), weight: 7 }); });
  });

  // Tapped routes: a wide glow in the route's own colour; the others fade.
  function highlightRoutes(names) {
    routeHiLayer.clearLayers();
    layer_castries_busroute_1.eachLayer(function (l) { routeStyle(l, names.indexOf(l.feature.properties.Name) < 0); });
    names.forEach(function (r) {
      L.polyline(LINES[r].map(function (c) { return [c[1], c[0]]; }),
        { color: RQ.routeColour(r), weight: 14, opacity: 0.35, interactive: false }).addTo(routeHiLayer);
    });
  }
  function clearHighlight() {
    routeHiLayer.clearLayers();
    layer_castries_busroute_1.eachLayer(function (l) { routeStyle(l, false); });
  }
  function routeList(names) {
    return '<div class="rq-stop"><b>' + (names.length > 1 ? 'Routes here' : 'Route') + '</b>' +
      names.map(function (r) {
        return '<p><button type="button" class="rq-btn rq-routebtn" data-rq="route" data-route="' + r + '">' +
          routeTag(r) + ' ' + DB.routes[r].dest + '</button></p>';
      }).join('') +
      (names.length > 1 ? '<p class="rq-small">Tap a route to see only that one.</p>' : '') + '</div>';
  }
  map.on('click', function (e) {
    var px = {};
    Object.keys(LINES).forEach(function (r) {
      px[r] = LINES[r].map(function (c) { var q = map.latLngToContainerPoint([c[1], c[0]]); return [q.x, q.y]; });
    });
    var names = RQ.routesNearPixel(px, [e.containerPoint.x, e.containerPoint.y], TAP_PX)
      .map(function (h) { return h.route; });
    if (!names.length) { clearHighlight(); return; }
    names.sort(function (a, b) { return ROUTE_NAMES.indexOf(a) - ROUTE_NAMES.indexOf(b); });
    highlightRoutes(names);
    L.popup({ maxWidth: 260 }).setLatLng(e.latlng).setContent(routeList(names)).openOn(map);
  });
  map.on('popupclose', clearHighlight);

  // One click handler for all popup buttons.
  map.on('popupopen', function (e) {
    var el = e.popup.getElement();
    if (!el) return;
    // Move the map so the popup is not hidden under the panel.
    var pad = panelPadding(10);
    // clear of the zoom buttons (left) and the "Find a bus" button (top)
    pad.topLeft = [Math.max(pad.topLeft[0], 60), Math.max(pad.topLeft[1], 70)];
    e.popup.options.autoPanPaddingTopLeft = pad.topLeft;
    e.popup.options.autoPanPaddingBottomRight = pad.bottomRight;
    e.popup.update();
    var buttons = el.querySelectorAll('[data-rq]');
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.onclick = function () {
        var action = btn.getAttribute('data-rq');
        if (action === 'set-home') {
          RQ.saveHome(storage, Number(btn.getAttribute('data-lat')), Number(btn.getAttribute('data-lng')));
          map.closePopup();
          showHome();
          fromSel.value = HOME;
          openPanel();
          update();
        } else if (action === 'remove-home') {
          RQ.clearHome(storage);
          map.closePopup();
          showHome();
          update();
        } else if (action === 'route') {
          var r = btn.getAttribute('data-route');
          map.closePopup();
          highlightRoutes([r]);
          var pad = panelPadding(30);
          map.fitBounds(L.latLngBounds(LINES[r].map(function (c) { return [c[1], c[0]]; })),
            { paddingTopLeft: pad.topLeft, paddingBottomRight: pad.bottomRight });
        } else if (action === 'from' || action === 'to') {
          (action === 'from' ? fromSel : toSel).value = btn.getAttribute('data-id');
          map.closePopup();
          openPanel();
          update();
        }
      };
    });
  });

  // ---------- map-only pinch zoom ----------
  // iPhone Safari ignores user-scalable=no, so stop page zoom gestures here.
  // Gestures on the map still reach Leaflet, which zooms the map itself.
  ['gesturestart', 'gesturechange'].forEach(function (type) {
    document.addEventListener(type, function (e) { e.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', function (e) {
    if (e.touches.length > 1 && !map.getContainer().contains(e.target)) e.preventDefault();
  }, { passive: false });

  // ---------- start ----------
  fillPlaces(toSel, false);
  showHome();
  fromSel.value = CASTRIES;
  toSel.value = GROS_ISLET;
  update(true); // fill the result text but keep the original map view
})();

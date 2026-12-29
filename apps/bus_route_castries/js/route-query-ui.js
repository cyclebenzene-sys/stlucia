/*
 * Route 1A query panel, home point and stop popups.
 * Needs: js/route-query-core.js (window.RouteQuery) and the page globals
 * created by qgis2web: map, layer_1Astop_3, json_1Astop_3, json_castries_busroute_1.
 */
(function () {
  'use strict';
  var RQ = window.RouteQuery;
  if (!RQ || typeof map === 'undefined' || typeof layer_1Astop_3 === 'undefined') return;

  var STOP_FEATURES = json_1Astop_3.features;
  var ROUTE_FEATURES = json_castries_busroute_1.features;
  var LINE_1A = (function () {
    for (var i = 0; i < ROUTE_FEATURES.length; i++) {
      if (ROUTE_FEATURES[i].properties.Name === '1A') return ROUTE_FEATURES[i].geometry.coordinates;
    }
    return [];
  })();
  var HOME = 'home';
  var storage = (function () {
    try { window.localStorage.setItem('slbus.test', '1'); window.localStorage.removeItem('slbus.test'); return window.localStorage; }
    catch (e) { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; }
  })();

  function labelOf(id) {
    for (var i = 0; i < RQ.STOPS.length; i++) if (RQ.STOPS[i].id === id) return RQ.STOPS[i].label;
    return '';
  }
  function distanceText(m) {
    return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m';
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
    '<div class="rq-head"><strong>Route 1A trip</strong>' +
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
  function fillStops(sel, withHome) {
    var keep = sel.value;
    sel.innerHTML = '';
    if (withHome) sel.appendChild(option(HOME, '🏠 My home'));
    RQ.STOPS.forEach(function (s) { sel.appendChild(option(String(s.id), s.label)); });
    if (keep && (keep !== HOME || withHome)) sel.value = keep;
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
    else pad.topLeft = [base, r.bottom + base];
    return pad;
  }

  // ---------- trip highlight ----------
  var tripLayer = L.layerGroup().addTo(map);

  function nearestVertex(id) {
    var c = STOP_FEATURES[id].geometry.coordinates, best = 0, bestD = Infinity;
    for (var i = 0; i < LINE_1A.length; i++) {
      var d = RQ.metres(c[1], c[0], LINE_1A[i][1], LINE_1A[i][0]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  function drawTrip(fromId, toId, homeLatLng) {
    tripLayer.clearLayers();
    var a = nearestVertex(fromId), b = nearestVertex(toId);
    var seg = LINE_1A.slice(Math.min(a, b), Math.max(a, b) + 1).map(function (p) { return [p[1], p[0]]; });
    if (seg.length < 2) return;
    L.polyline(seg, { color: '#1d4ed8', weight: 8, opacity: 0.75, interactive: false }).addTo(tripLayer);
    [fromId, toId].forEach(function (id) {
      var c = STOP_FEATURES[id].geometry.coordinates;
      L.circleMarker([c[1], c[0]], { radius: 8, color: '#fff', weight: 3, fillColor: '#1d4ed8', fillOpacity: 1, interactive: false }).addTo(tripLayer);
    });
    var bounds = L.latLngBounds(seg);
    if (homeLatLng) {
      var s = STOP_FEATURES[fromId].geometry.coordinates;
      L.polyline([homeLatLng, [s[1], s[0]]], { color: '#1d4ed8', weight: 3, dashArray: '4 6', interactive: false }).addTo(tripLayer);
      bounds.extend(homeLatLng);
    }
    var pad = panelPadding(40);
    map.fitBounds(bounds, { paddingTopLeft: pad.topLeft, paddingBottomRight: pad.bottomRight });
  }

  // ---------- result ----------
  function update(quiet) {
    var ticket = ticketSel.value;
    var toId = Number(toSel.value);
    var fromId, walk = null, home = null;
    if (fromSel.value === HOME) {
      home = RQ.loadHome(storage);
      if (!home) { fillStops(fromSel, false); return update(quiet); }
      var n = RQ.nearestStop(home.lat, home.lng, STOP_FEATURES);
      fromId = n.id; walk = n.meters;
    } else {
      fromId = Number(fromSel.value);
    }

    var html = '';
    if (walk !== null) {
      html += '<p>🚶 Walk ' + distanceText(walk) + ' to <b>' + labelOf(fromId) + '</b></p>';
      if (walk > 1000) html += '<p class="rq-warn">Your home is far from route 1A.</p>';
    }
    var f = RQ.fare(fromId, toId, ticket);
    if (!f) {
      tripLayer.clearLayers();
      resultBox.innerHTML = html + '<p class="rq-warn">Pick two different stops.</p>';
      return;
    }
    html +=
      '<p>Take <span class="rq-route">1A</span> from <b>' + labelOf(fromId) + '</b> to <b>' + labelOf(toId) + '</b></p>' +
      '<p class="rq-fare">EC$' + f.amount.toFixed(2) +
      (f.official
        ? ' <span class="rq-tag rq-official">2022 official fare</span>'
        : ' <span class="rq-tag rq-estimate">Estimate</span>') + '</p>' +
      (f.official ? '' : '<p class="rq-small">This stop pair is not listed in the official fare table; the fare is estimated from it.</p>') +
      '<p class="rq-small">No fixed timetable — wave the bus down at the stop.</p>';
    resultBox.innerHTML = html;
    if (!quiet) drawTrip(fromId, toId, home ? [home.lat, home.lng] : null);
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
    fillStops(fromSel, !!home);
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

  // ---------- stop popups ----------
  layer_1Astop_3.eachLayer(function (layer) {
    var id = STOP_FEATURES.indexOf(layer.feature);
    if (id < 0) return;
    var routes = RQ.routesNearStop(layer.feature, ROUTE_FEATURES);
    layer.setRadius(6);
    layer.bindPopup(
      '<div class="rq-stop"><b>' + labelOf(id) + '</b>' +
      '<p>Routes here: ' + routes.map(function (r) { return '<span class="rq-route">' + r + '</span>'; }).join(' ') + '</p>' +
      '<button type="button" class="rq-btn" data-rq="from" data-id="' + id + '">From here</button> ' +
      '<button type="button" class="rq-btn" data-rq="to" data-id="' + id + '">To here</button></div>',
      { maxWidth: 260 }
    );
  });

  // One click handler for all popup buttons.
  map.on('popupopen', function (e) {
    var el = e.popup.getElement();
    if (!el) return;
    // Move the map so the popup is not hidden under the panel.
    var pad = panelPadding(10);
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
  fillStops(toSel, false);
  showHome();
  fromSel.value = String(RQ.STOPS[0].id);               // Castries
  toSel.value = String(RQ.STOPS[RQ.STOPS.length - 1].id); // Gros Islet Town
  update(true); // fill the result text but keep the original map view
})();

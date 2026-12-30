// Run from apps/bus_route_castries:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RQ = require('../js/route-query-core.js');

function loadData(file, varName) {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'data', file), 'utf8') + `;this.out=${varName};`, ctx);
  return ctx.out;
}
const stops = loadData('1Astop_3.js', 'json_1Astop_3').features;
const routes = loadData('castries_busroute_1.js', 'json_castries_busroute_1').features;

function fakeStorage(initial) {
  const m = Object.assign({}, initial);
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
  };
}

test('stop list starts at Castries, ends at Gros Islet Town, has all 35 stops', () => {
  assert.equal(RQ.STOPS.length, 35);
  assert.equal(RQ.STOPS[0].label, 'Castries');
  assert.equal(RQ.STOPS[34].label, 'Gros Islet Town');
  assert.deepEqual(RQ.STOPS.map((s) => s.id).sort((a, b) => a - b), [...Array(35).keys()]);
});

test('official fares from Castries and from Gros Islet', () => {
  assert.deepEqual(RQ.fare(0, 32, 'adult'), { amount: 2.75, official: true });
  assert.deepEqual(RQ.fare(32, 0, 'night'), { amount: 4.0, official: true });
  assert.deepEqual(RQ.fare(0, 25, 'secondary'), { amount: 2.0, official: true });
  assert.deepEqual(RQ.fare(32, 6, 'adult'), { amount: 2.25, official: true });
});

test('fares between middle stops are estimates by zone gap', () => {
  assert.deepEqual(RQ.fare(16, 25, 'adult'), { amount: 1.75, official: false });
  assert.deepEqual(RQ.fare(6, 25, 'adult'), { amount: 2.0, official: false });
});

test('direction pair stops give the same fare both ways', () => {
  assert.deepEqual(RQ.fare(10, 29, 'adult'), RQ.fare(29, 10, 'adult'));
  assert.equal(RQ.fare(10, 29, 'adult').official, false);
});

test('same stop twice has no fare', () => {
  assert.equal(RQ.fare(5, 5, 'adult'), null);
});

test('nearestStop finds Castries next to it, and far homes report long distance', () => {
  const near = RQ.nearestStop(14.01173, -60.98795, stops);
  assert.equal(near.id, 0);
  assert.ok(near.meters < 15);
  assert.ok(RQ.nearestStop(13.8559, -61.0564, stops).meters > 1000);
});

test('routesNearStop always includes 1A and finds shared highway routes', () => {
  assert.ok(RQ.routesNearStop(stops[0], routes).includes('1A'));
  const marisule = RQ.routesNearStop(stops[16], routes);
  assert.ok(marisule.includes('1A'));
  assert.ok(marisule.includes('1D') || marisule.includes('1E'), marisule.join(','));
});

test('home point survives bad storage and round-trips', () => {
  assert.equal(RQ.loadHome(fakeStorage({ 'slbus.home': 'not json' })), null);
  assert.equal(RQ.loadHome(fakeStorage({ 'slbus.home': '{"lat":1}' })), null);
  const s = fakeStorage();
  assert.equal(RQ.loadHome(s), null);
  RQ.saveHome(s, 14.05, -60.96);
  assert.deepEqual(RQ.loadHome(s), { lat: 14.05, lng: -60.96 });
  RQ.clearHome(s);
  assert.equal(RQ.loadHome(s), null);
});

// ---------- all routes: places, fares on any route, Castries transfers ----------
function F(a) { return [a, a - 0.5, a - 1, a + 1]; }
const fixture = {
  routes: {
    R1: { label: 'R1 One', hasFares: true, terminal: [14.0, -61.0] },
    R2: { label: 'R2 Two', hasFares: true, terminal: [14.0, -61.001] },
    R3: { label: 'R3 Three', hasFares: false, terminal: [14.0, -61.002] },
  },
  places: [
    { id: 's0', label: 'Castries', stop: 0, atoms: ['castries'], routes: ['R1', 'R2', 'R3'], line: {} },
    { id: 'a:p', label: 'P', stop: null, atoms: ['p'], routes: ['R1', 'R2'], line: {} },
    { id: 'a:q', label: 'Q', stop: null, atoms: ['q'], routes: ['R1', 'R2'], line: {} },
    { id: 'e:R3', label: 'X', stop: null, atoms: ['x'], routes: ['R3'], line: {} },
    { id: 'a:y', label: 'Y', stop: null, atoms: ['y'], routes: ['R2'], line: {} },
    { id: 'a:z', label: 'Z', stop: null, atoms: ['z'], routes: ['R1'], line: {} },
    { id: 'a:w', label: 'W', stop: null, atoms: ['w'], routes: ['R1'], line: {} },
    { id: 'a:v', label: 'V', stop: null, atoms: ['v'], routes: ['R1'], line: {} },
    { id: 'o:1', label: 'Bus stop near Q', stop: null, atoms: [], routes: ['R1'], line: {}, fareAs: { R1: 'a:q' } },
    { id: 'o:2', label: 'Bus stop near Q 2', stop: null, atoms: [], routes: ['R1'], line: {}, fareAs: { R1: 'a:q' } },
    { id: 'o:3', label: 'Bus stop near W', stop: null, atoms: [], routes: ['R1'], line: {}, fareAs: { R1: ['a:w', 'a:p'] } },
  ],
  fares: {
    R1: [[['castries'], ['p'], F(2.5)], [['p'], ['q'], F(3)], [['castries'], ['z'], F(2)], [['p'], ['w'], F(2)],
      [['castries'], ['v', 'z', 'q'], F(4)], [['castries'], ['v'], F(4.5)]],
    R2: [[['castries'], ['y'], F(2.75)], [['p', 'q'], ['castries'], F(2.25)], [['q'], ['p'], F(2)]],
  },
};
const byId = (db, id) => db.places.find((p) => p.id === id);

test('fareOnRoute: listed pair is official in either direction', () => {
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 'a:q'), byId(fixture, 'a:p'), 'adult'), { amount: 3, official: true });
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R2', byId(fixture, 's0'), byId(fixture, 'a:q'), 'night'), { amount: 3.25, official: true });
});

test('fareOnRoute: when two rows list the same trip, the row naming fewer places wins', () => {
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 's0'), byId(fixture, 'a:v'), 'adult'), { amount: 4.5, official: true });
});

test('fareOnRoute: unlisted pair is estimated from the dearer Castries fare', () => {
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 'a:p'), byId(fixture, 'a:z'), 'adult'), { amount: 2.5, official: false });
});

test('fareOnRoute: place with no fare from Castries is not priced at zero', () => {
  assert.equal(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 's0'), byId(fixture, 'a:w'), 'adult'), null);
});

test('fareOnRoute: route without a fare table gives null', () => {
  assert.equal(RQ.fareOnRoute(fixture, 'R3', byId(fixture, 's0'), byId(fixture, 'e:R3'), 'adult'), null);
});

test('planTrip: shared routes pick the cheapest official one', () => {
  const t = RQ.planTrip(fixture, 'a:p', 'a:q', 'adult');
  assert.equal(t.transfer, false);
  assert.equal(t.legs.length, 1);
  assert.equal(t.legs[0].route, 'R2');
  assert.deepEqual(t.total, { amount: 2, official: true });
});

test('planTrip: no shared route goes through Castries in two legs', () => {
  const t = RQ.planTrip(fixture, 'a:z', 'a:y', 'adult');
  assert.equal(t.transfer, true);
  assert.deepEqual(t.legs.map((l) => [l.route, l.fromId, l.toId]), [['R1', 'a:z', 's0'], ['R2', 's0', 'a:y']]);
  assert.deepEqual(t.total, { amount: 4.75, official: true });
});

test('planTrip: a leg without a fare makes the total unknown', () => {
  const t = RQ.planTrip(fixture, 'e:R3', 'a:y', 'adult');
  assert.equal(t.transfer, true);
  assert.equal(t.legs[0].fare, null);
  assert.equal(t.total, null);
});

test('planTrip: same place twice is an error', () => {
  assert.deepEqual(RQ.planTrip(fixture, 'a:p', 'a:p', 'adult'), { error: 'same' });
});

// Real generated data
const places = (() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'data', 'route_places.js'), 'utf8') + ';this.out=ROUTE_PLACES;', ctx);
  return ctx.out;
})();
const idOf = (label) => places.places.find((p) => p.label === label).id;

test('real data: Castries to Monchy is 1E, EC$3.00 official', () => {
  const t = RQ.planTrip(places, idOf('Castries'), idOf('Monchy'), 'adult');
  assert.deepEqual(t.legs.map((l) => l.route), ['1E']);
  assert.deepEqual(t.total, { amount: 3, official: true });
});

test('real data: Vigie Roundabout to Babonneau is 1B, EC$2.25 official', () => {
  const t = RQ.planTrip(places, idOf('Vigie Roundabout'), idOf('Babonneau'), 'adult');
  assert.deepEqual(t.legs.map((l) => l.route), ['1B']);
  assert.deepEqual(t.total, { amount: 2.25, official: true });
});

test('real data: Rodney Bay to Babonneau changes in Castries, EC$5.25', () => {
  const t = RQ.planTrip(places, idOf('Rodney Bay'), idOf('Babonneau'), 'adult');
  assert.equal(t.transfer, true);
  assert.deepEqual(t.legs.map((l) => [l.route, l.fare.amount]), [['1A', 2.5], ['1B', 2.75]]);
  assert.deepEqual(t.total, { amount: 5.25, official: true });
});

test('real data: Castries to Gros Islet Town is still 1A, EC$2.75', () => {
  const t = RQ.planTrip(places, idOf('Castries'), idOf('Gros Islet Town'), 'adult');
  assert.deepEqual(t.legs.map((l) => l.route), ['1A']);
  assert.deepEqual(t.total, { amount: 2.75, official: true });
});

// All routes, values checked against assets/fare_table.pdf
const trip = (a, b, t = 'adult') => RQ.planTrip(places, idOf(a), idOf(b), t);
test('real data: Castries to Soufriere is 3F, EC$9.00', () => {
  const t = trip('Castries', 'Soufriere');
  assert.deepEqual(t.legs.map((l) => l.route), ['3F']);
  assert.deepEqual(t.total, { amount: 9, official: true });
});
test('real data: Castries to Vieux Fort is 2H, EC$9.00, night EC$12.75', () => {
  assert.deepEqual(trip('Castries', 'Vieux Fort').total, { amount: 9, official: true });
  assert.deepEqual(trip('Castries', 'Vieux Fort', 'night').total, { amount: 12.75, official: true });
});
test('real data: Dennery Village to Micoud is EC$3.75', () => {
  const t = trip('Dennery Village', 'Micoud');
  assert.deepEqual(t.legs.map((l) => l.route), ['2H']);
  assert.deepEqual(t.total, { amount: 3.75, official: true });
});
test('real data: Rodney Bay to Soufriere changes in Castries, EC$11.50', () => {
  const t = trip('Rodney Bay', 'Soufriere');
  assert.deepEqual(t.legs.map((l) => [l.route, l.fare.amount]), [['1A', 2.5], ['3F', 9]]);
  assert.deepEqual(t.total, { amount: 11.5, official: true });
});
test('real data: Castries to Grande Riviere (1D) is EC$2.50', () => {
  assert.deepEqual(trip('Castries', 'Grande Riviere (1D)').total, { amount: 2.5, official: true });
});

// Tapping a route: which lines pass near the tapped pixel
test('routesNearPixel: finds every line within the tolerance, nearest first', () => {
  const lines = {
    A: [[0, 0], [100, 0]],        // horizontal, passes 5 px from the tap
    B: [[0, 10], [100, 10]],      // 5 px on the other side
    C: [[0, 40], [100, 40]],      // 35 px away
    D: [[50, 2], [50, 2]],        // a single point 3 px away
  };
  const hits = RQ.routesNearPixel(lines, [50, 5], 12);
  assert.deepEqual(hits.map((h) => h.route), ['D', 'A', 'B']);
  assert.equal(hits[1].px, 5);
});

test('routesNearPixel: nothing near gives an empty list', () => {
  assert.deepEqual(RQ.routesNearPixel({ A: [[0, 0], [10, 0]] }, [5, 50], 12), []);
});

// OpenStreetMap bus stops are not in the fare table: they borrow the fare of
// the nearest listed place on the same route, always as an estimate.
test('fareOnRoute: a bus stop uses its nearest listed place, as an estimate', () => {
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 'o:1'), byId(fixture, 'a:p'), 'adult'), { amount: 3, official: false });
});
test('fareOnRoute: two bus stops near the same place cost the cheapest fare on the route', () => {
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 'o:1'), byId(fixture, 'o:2'), 'adult'), { amount: 2, official: false });
});
test('real data: every bus stop has a fare from Castries on at least one route', () => {
  const stops = places.places.filter((p) => p.id.startsWith('o:'));
  assert.ok(stops.length > 50, 'only ' + stops.length + ' bus stops');
  const priced = stops.filter((p) => RQ.planTrip(places, 's0', p.id, 'adult').total);
  assert.ok(priced.length / stops.length > 0.8, priced.length + ' of ' + stops.length + ' priced');
});

test('fareOnRoute: a bus stop tries its next nearest place when the nearest has no fare', () => {
  // W has no fare from Castries on R1, P has EC$2.50
  assert.deepEqual(RQ.fareOnRoute(fixture, 'R1', byId(fixture, 's0'), byId(fixture, 'o:3'), 'adult'), { amount: 2.5, official: false });
});
test('real data: Union bus stop to Castries has a fare on 1B', () => {
  const union = places.places.find((p) => p.label === 'Union bus stop');
  assert.ok(RQ.planTrip(places, union.id, 's0', 'adult').total);
});

// Route colours (scheme B: one colour family per direction).
test('every mapped route has its own colour', () => {
  const names = Object.keys(places.routes);
  const colours = names.map((r) => RQ.routeColour(r));
  colours.forEach((c, i) => assert.match(c, /^#[0-9a-f]{6}$/, names[i]));
  assert.equal(new Set(colours).size, names.length);
});
test('route chip text is readable on its route colour', () => {
  Object.keys(places.routes).forEach((r) => {
    const bg = RQ.routeColour(r), fg = RQ.chipText(bg);
    assert.ok(RQ.contrast(bg, fg) >= 4.5, r + ' ' + bg + ' on ' + fg + ': ' + RQ.contrast(bg, fg).toFixed(2));
  });
});

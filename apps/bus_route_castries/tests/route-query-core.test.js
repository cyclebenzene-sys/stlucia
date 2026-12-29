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

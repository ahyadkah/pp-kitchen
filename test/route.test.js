'use strict';
// Порядок объезда курьера: от кухни к ближайшему адресу, 2-opt без петель, адреса без точки — к своей махалле.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const R = require('../public/route.js');

const C = { lat: 41.0, lng: 71.67 }; // кухня
const at = (name, dLat, dLng, district = '') => ({ name, c: { lat: C.lat + dLat, lng: C.lng + dLng, district } });
const names = (xs) => xs.map((x) => x.name);
const pt = (x) => x.c, dist = (x) => x.c.district;

test('от кухни — к ближайшему адресу, дальше по цепочке, а не по алфавиту махалли', () => {
  // точки на одной линии к востоку от кухни, в списке — вперемешку
  const xs = [at('далеко', 0, 0.04, 'А'), at('рядом', 0, 0.01, 'Я'), at('средне', 0, 0.02, 'Б'), at('дальше', 0, 0.03, 'В')];
  assert.deepEqual(names(R.order(xs, C, pt, dist)), ['рядом', 'средне', 'дальше', 'далеко']);
});

test('без точки кухни — от первого адреса списка, как раньше', () => {
  const xs = [at('первый', 0, 0.04), at('b', 0, 0.01), at('c', 0, 0.03)];
  const o = names(R.order(xs, null, pt, dist));
  assert.equal(o.length, 3);
  assert.ok(o[0] === 'первый' || o[2] === 'первый', 'путь идёт от края, без возвратов');
});

test('2-opt убирает петлю: путь не длиннее «ближайшего соседа» и без пересечений', () => {
  // квадрат: ближайший сосед из угла даёт крест, 2-opt его распутывает
  const xs = [at('a', 0.010, 0.010), at('b', 0.010, 0.020), at('c', 0.001, 0.021), at('d', 0.020, 0.011), at('e', 0.021, 0.022)];
  const o = R.order(xs, C, pt, dist);
  const len = (arr) => R.km(arr.map(pt), C);
  // перебор всех порядков: 2-opt должен попасть в оптимум или очень близко
  const perm = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  const best = Math.min(...perm(xs).map(len));
  assert.ok(len(o) <= best * 1.05 + 1e-9, `${len(o).toFixed(3)} км против лучших ${best.toFixed(3)} км`);
});

test('две подписки одного клиента — одна остановка; без точки — за последним адресом той же махалли', () => {
  const a1 = at('Азиз', 0, 0.01, 'Дашт'), a2 = { name: 'Азиз-2', c: a1.c };
  const xs = [at('Бобур', 0, 0.03, 'Маърифат'), { name: 'без точки', c: { district: ' дашт ', lat: null, lng: null } }, a1, at('Вали', 0, 0.02, 'Дашт'), a2, { name: 'неизвестно где', c: { district: 'Новая' } }];
  const o = names(R.order(xs, C, pt, dist));
  assert.deepEqual(o, ['Азиз', 'Азиз-2', 'Вали', 'без точки', 'Бобур', 'неизвестно где']);
});

test('пусто и одна точка — без ошибок', () => {
  assert.deepEqual(R.order([], C, pt, dist), []);
  assert.deepEqual(names(R.order([at('один', 0, 0.01)], C, pt, dist)), ['один']);
  assert.deepEqual(names(R.order([{ name: 'x', c: {} }], C, pt, dist)), ['x']);
});

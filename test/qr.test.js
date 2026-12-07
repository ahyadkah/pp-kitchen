'use strict';
// QR-код на наклейках: размер, служебные узоры и SVG. Что код читается камерой, проверено декодером OpenCV при разработке.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../public/qr.js');

test('ссылка на кабинет — QR версии 2 (25×25) с тремя «глазками» по углам', () => {
  const q = Q.matrix('https://ritmda-app.uz/my', 'M');
  assert.equal(q.version, 2); assert.equal(q.size, 25);
  const eye = (x0, y0) => { for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) { const d = Math.max(Math.abs(x - 3), Math.abs(y - 3)); assert.equal(q.dark(x0 + x, y0 + y), d !== 2, `глазок ${x0},${y0}: ${x},${y}`); } };
  eye(0, 0); eye(18, 0); eye(0, 18);
  for (let i = 8; i < 17; i++) assert.equal(q.dark(i, 6), i % 2 === 0, 'полоса синхронизации');
  assert.equal(q.dark(8, 17), true, 'тёмный модуль');
});

test('длина текста выбирает версию, слишком длинный — ошибка', () => {
  assert.equal(Q.matrix('HELLO', 'Q').version, 1);
  assert.equal(Q.matrix('Ritmda — кабинет клиента: ritmda-app.uz/my?from=label&n=12345', 'M').version, 5); // UTF-8
  assert.ok(Q.matrix('x'.repeat(200), 'L').version >= 7); // с блоком версии
  assert.throws(() => Q.matrix('x'.repeat(400), 'H'));
});

test('один и тот же текст — один и тот же код; SVG — один путь без стилей', () => {
  const a = Q.svg('https://ritmda-app.uz/my'), b = Q.svg('https://ritmda-app.uz/my');
  assert.equal(a, b);
  assert.match(a, /^<svg class="qr" viewBox="-2 -2 29 29" shape-rendering="crispEdges" aria-hidden="true"><path d="M0 0h7v1h-7z/);
  assert.doesNotMatch(a, /style=/);
});

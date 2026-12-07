'use strict';
// Разбор ссылок из карт, короткие ссылки и адрес по точке — без выхода в интернет (подменённый fetch).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const geo = require('../server/geo');

test('координаты из ссылок разных карт и из текста', () => {
  const cases = [
    ['41.00123, 71.67231', 41.00123, 71.67231],
    ['71.67231, 41.00123', 41.00123, 71.67231],
    ['41,00123 71,67231', 41.00123, 71.67231],
    ['41°00\'04.4"N 71°40\'20.3"E', 41.001222, 71.672306],
    ['https://www.google.com/maps/place/X/@40.9983,71.6489,15z/data=!3m1!4b1!4m6!3m5!1s0x38!8m2!3d41.0005!4d71.6726!16z', 41.0005, 71.6726],
    ['https://maps.google.com/?q=41.0005,+71.6726', 41.0005, 71.6726],
    ['https://yandex.uz/maps/?ll=71.6726%2C41.0005&pt=71.6730,41.0010&z=17', 41.001, 71.673],
    ['https://yandex.ru/maps/?rtext=~41.0005%2C71.6726&rtt=auto', 41.0005, 71.6726],
    ['https://2gis.uz/namangan/geo/71.6726%2C41.0005', 41.0005, 71.6726],
    ['https://www.openstreetmap.org/?mlat=41.0005&mlon=71.6726#map=17/41.0/71.6', 41.0005, 71.6726],
    ['geo:41.0005,71.6726?z=17', 41.0005, 71.6726],
  ];
  for (const [t, lat, lng] of cases) { const p = geo.parseText(t); assert.ok(p, t); assert.equal(p.lat, lat, t); assert.equal(p.lng, lng, t); }
  assert.equal(geo.parseText('https://www.google.com/maps/@41.0005,71.6726,17z').approx, true);
  assert.equal(geo.parseText('ул. Навои 27'), null);
  assert.equal(geo.parseText('+998 90 123 45 67'), null);
});

test('короткая ссылка: идём по переадресации только к сервисам карт', async () => {
  const seen = [];
  const fake = async (url) => {
    seen.push(url);
    if (url.startsWith('https://maps.app.goo.gl/')) return new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/place/Ritmda/@41.0,71.6,17z/data=!3d41.0011!4d71.6722' } });
    return new Response('нет', { status: 404 });
  };
  const p = await geo.resolveLinks('Вот локация https://maps.app.goo.gl/AbCd123', fake);
  assert.deepEqual([p.lat, p.lng], [41.0011, 71.6722]);
  assert.equal(await geo.resolveLinks('https://evil.example.com/x', fake), null);
  assert.equal(seen.filter((u) => u.includes('evil')).length, 0);
});

test('адрес по точке из OpenStreetMap', async () => {
  const fake = async () => new Response(JSON.stringify({ address: { suburb: 'махалля Юкори Гирвон', road: 'улица Афсоналар Водийси', house_number: '3', city: 'Наманган' } }), { headers: { 'content-type': 'application/json' } });
  const r = await geo.reverse({ role: 'owner' }, { lat: '41.0120', lng: '71.6100' }, fake);
  assert.deepEqual(r, { ok: true, district: 'махалля Юкори Гирвон', addr: 'улица Афсоналар Водийси, 3', city: 'Наманган' });
  const bad = await geo.reverse({ role: 'owner' }, { lat: '41.5', lng: '71.5' }, async () => { throw new Error('offline'); });
  assert.equal(bad.ok, false);
  await assert.rejects(() => geo.reverse({ role: 'cook' }, { lat: '41', lng: '71' }, fake));
});

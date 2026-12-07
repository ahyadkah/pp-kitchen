'use strict';
// Точка доставки на карте.
// 1) Разбор ссылок из карт (Google, Яндекс, 2ГИС, Apple, OpenStreetMap, geo:) и просто координат.
// 2) Короткие ссылки (maps.app.goo.gl, yandex.uz/maps/-/…): узнаём, куда они ведут, только у сервисов карт из списка.
// 3) Адрес по точке через OpenStreetMap Nominatim: не чаще 1 запроса в секунду, ответы запоминаются.
const { err } = require('./util');

const CITY = { lat: 41.0006, lng: 71.6726 }; // центр Намангана
const FAR_KM = 60;
const UZ = { lat: [37.1, 45.6], lng: [55.9, 73.2] };
const inUz = (lat, lng) => lat >= UZ.lat[0] && lat <= UZ.lat[1] && lng >= UZ.lng[0] && lng <= UZ.lng[1];
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const UA = 'Ritmda/1.0 (+https://ritmda-app.uz; delivery address)';

function distKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Точка из пары чисел. Если широта и долгота перепутаны, а наоборот получается Узбекистан — меняем местами. */
function point(lat, lng, approx) {
  lat = Number(lat); lng = Number(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  if (!inUz(lat, lng) && inUz(lng, lat)) [lat, lng] = [lng, lat];
  return { lat: r6(lat), lng: r6(lng), approx: !!approx };
}

function decodeAll(s) {
  let t = String(s || '');
  for (let i = 0; i < 4; i++) {
    let d;
    try { d = decodeURIComponent(t); } catch (_) { d = t.replace(/%2C/gi, ',').replace(/%7E/gi, '~').replace(/%5B/gi, '[').replace(/%5D/gi, ']').replace(/%2F/gi, '/'); }
    if (d === t) break;
    t = d;
  }
  return t.replace(/\+/g, ' ');
}

const N = '(-?\\d{1,3}(?:\\.\\d+)?)';
const S = '\\s*,\\s*';
const GOOGLE = /google\.|goo\.gl|\bg\.co\//;
const YANDEX = /yandex\.|\bya\.(?:ru|cc)\//;
// ll: true — в ссылке «широта, долгота»; false — «долгота, широта» (Яндекс, 2ГИС). approx — центр карты, а не метка.
const RULES = [
  { host: GOOGLE, re: /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, ll: true },
  { host: GOOGLE, re: new RegExp(`[?&](?:q|query|destination|daddr|center|ll)=(?:loc:)?${N}${S}${N}`), ll: true },
  { host: GOOGLE, re: new RegExp(`/(?:place|search)/${N}${S}${N}`), ll: true },
  { host: GOOGLE, re: new RegExp(`@${N},${N},`), ll: true, approx: true },
  { host: YANDEX, re: new RegExp(`whatshere\\[point\\]=${N}${S}${N}`), ll: false },
  { host: YANDEX, re: new RegExp(`[?&]pt=${N}${S}${N}`), ll: false },
  { host: YANDEX, re: new RegExp(`[?&]rtext=[^&#]*~${N}${S}${N}(?:[&#]|$)`), ll: true },
  { host: YANDEX, re: new RegExp(`[?&]ll=${N}${S}${N}`), ll: false, approx: true },
  { host: YANDEX, re: new RegExp(`[?&]sll=${N}${S}${N}`), ll: false, approx: true },
  { host: /2gis\./, re: new RegExp(`/geo/${N}${S}${N}`), ll: false },
  { host: /2gis\./, re: new RegExp(`[?&]m=${N}${S}${N}`), ll: false, approx: true },
  { host: /apple\.com/, re: new RegExp(`[?&](?:q|ll|daddr|sll|coordinate)=${N}${S}${N}`), ll: true },
  { host: /openstreetmap\.|osm\.org/, re: /mlat=(-?\d+\.\d+)&mlon=(-?\d+\.\d+)/, ll: true },
  { host: /openstreetmap\.|osm\.org/, re: /#map=\d+\/(-?\d+\.\d+)\/(-?\d+\.\d+)/, ll: true, approx: true },
  { host: null, re: new RegExp(`geo:${N}${S}${N}`), ll: true },
];

function plain(t) {
  let m = t.match(/(-?\d{1,3}\.\d{3,})\s*°?\s*([NSСЮ])?\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})\s*°?\s*([EWВЗ])?/i);
  if (m) {
    let a = +m[1], b = +m[3];
    if (/[SЮ]/i.test(m[2] || '')) a = -Math.abs(a);
    if (/[WЗ]/i.test(m[4] || '')) b = -Math.abs(b);
    return point(a, b);
  }
  m = t.match(/(-?\d{1,3},\d{3,})\s*[;\s]\s*(-?\d{1,3},\d{3,})/);
  if (m) return point(m[1].replace(',', '.'), m[2].replace(',', '.'));
  m = t.match(/(\d{1,3})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”]|'')?\s*([NSСЮ])?[\s,;]*(\d{1,3})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”]|'')?\s*([EWВЗ])?/i);
  if (m) {
    const dms = (d, mi, s) => +d + +mi / 60 + +String(s).replace(',', '.') / 3600;
    let a = dms(m[1], m[2], m[3]), b = dms(m[5], m[6], m[7]);
    if (/[SЮ]/i.test(m[4] || '')) a = -a;
    if (/[WЗ]/i.test(m[8] || '')) b = -b;
    return point(a, b);
  }
  return null;
}

/** Координаты из ссылки или текста; null — не нашли. */
function parseText(text) {
  const t = decodeAll(text).slice(0, 6000);
  const low = t.toLowerCase();
  for (const r of RULES) {
    if (r.host && !r.host.test(low)) continue;
    const m = t.match(r.re);
    if (!m) continue;
    const p = r.ll ? point(m[1], m[2], r.approx) : point(m[2], m[1], r.approx);
    if (p) return p;
  }
  return plain(t);
}

// ---------- короткие ссылки ----------
const RESOLVE_HOSTS = /^(?:maps\.app\.goo\.gl|goo\.gl|g\.co|(?:www\.|maps\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?|(?:www\.|maps\.)?yandex\.(?:uz|ru|com|kz|by)|ya\.cc|go\.2gis\.com|(?:www\.)?2gis\.(?:uz|ru|kz|com)|maps\.apple\.com)$/i;

async function readLimited(r, max) {
  if (!r.body) return '';
  const reader = r.body.getReader(); const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value)); size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); break; }
  }
  return Buffer.concat(chunks).toString('utf8');
}
function parseBody(html) {
  for (const m of html.matchAll(/<meta[^>]+(?:property|name|itemprop)=["'](?:og:url|og:image|image)["'][^>]*content=["']([^"']+)["']/gi)) {
    const p = parseText(m[1].replace(/&amp;/g, '&'));
    if (p) return { ...p, approx: true };
    const c = decodeAll(m[1]).match(/(?:center|markers)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (c) { const q = point(c[1], c[2], true); if (q) return q; }
  }
  return null;
}
async function resolveLinks(text, fetchFn = fetch) {
  const urls = (String(text).match(/https?:\/\/[^\s<>"']+/gi) || []).slice(0, 2);
  for (const first of urls) {
    let u = first;
    for (let hop = 0; hop < 5; hop++) {
      let url; try { url = new URL(u); } catch (_) { break; }
      if (!/^https?:$/.test(url.protocol) || !RESOLVE_HOSTS.test(url.hostname)) break;
      url.protocol = 'https:';
      let r;
      try { r = await fetchFn(url.href, { redirect: 'manual', headers: { 'User-Agent': UA, 'Accept-Language': 'ru' }, signal: AbortSignal.timeout(6000) }); } catch (_) { break; }
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        try { await r.body?.cancel(); } catch (_) { /* тело не нужно */ }
        const next = new URL(loc, url).href;
        const p = parseText(next);
        if (p) return p;
        u = next; continue;
      }
      if (r.ok && /html/i.test(r.headers.get('content-type') || '')) { const p = parseBody(await readLimited(r, 600000)); if (p) return p; } else { try { await r.body?.cancel(); } catch (_) { /* тело не нужно */ } }
      break;
    }
  }
  return null;
}

/** Точки на карте ставит только владелец: курьер и повар данные клиентов не меняют. */
function allow(me) { if (me.role !== 'owner') throw err.forbidden('Точку на карте ставит владелец'); }

/** POST /api/geo/parse { text } — координаты из ссылки или текста. */
async function parse(me, body) {
  allow(me);
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
  if (!text) throw err.validation('Вставьте ссылку на точку или координаты', { text: 'required' });
  let p = parseText(text);
  if (!p && /https?:\/\//i.test(text)) p = await resolveLinks(text);
  if (!p) throw err.validation('В ссылке нет координат. В картах нажмите на точку → «Поделиться» и вставьте ссылку, или вставьте координаты, например 41.00123, 71.67231', { text: 'geo' });
  const km = distKm(CITY, p);
  return { lat: p.lat, lng: p.lng, approx: p.approx, km: Math.round(km), far: km > FAR_KM };
}

// ---------- адрес по точке ----------
const cache = new Map();
let lastAt = 0;
let chain = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s || '').replace(/[<>]/g, '').trim().slice(0, 150);

async function lookup(p, fetchFn) {
  const wait = lastAt + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastAt = Date.now();
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p.lat}&lon=${p.lng}&zoom=18&addressdetails=1&accept-language=ru`;
  const r = await fetchFn(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error('nominatim ' + r.status);
  const j = await r.json();
  const a = j.address || {};
  const district = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.residential || a.village || a.hamlet || '';
  const road = a.road || a.pedestrian || a.footway || '';
  const addr = road ? road + (a.house_number ? ', ' + a.house_number : '') : (j.name || '');
  return { ok: true, district: clean(district), addr: clean(addr), city: clean(a.city || a.town || a.village || '') };
}
/** GET /api/geo/reverse?lat=&lng= — махалля, улица и дом по точке (если есть в OpenStreetMap). */
async function reverse(me, q, fetchFn = fetch) {
  allow(me);
  return reverseAt(q, fetchFn);
}
/** То же без проверки роли — для кабинета клиента (там свой лимит запросов, server/cabinet.js). */
async function reverseAt(q, fetchFn = fetch) {
  const p = point(q.lat, q.lng);
  if (!p) throw err.validation('Неверные координаты', { lat: 'geo' });
  const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  if (cache.has(key)) return cache.get(key);
  const job = chain.then(() => lookup(p, fetchFn));
  chain = job.catch(() => {});
  let out;
  try { out = await job; } catch (_) { return { ok: false }; }
  cache.set(key, out);
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return out;
}

/** Точка из тела запроса: undefined — поля не переданы, {lat:null,lng:null} — точку убрали. */
function read(body, required) {
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const empty = (v) => v === null || v === undefined || v === '';
  if (!has('lat') && !has('lng')) { if (required) throw err.validation('Точка на карте: обязательное поле', { lat: 'required' }); return undefined; }
  if (empty(body.lat) && empty(body.lng)) { if (required) throw err.validation('Точка на карте: обязательное поле', { lat: 'required' }); return { lat: null, lng: null }; }
  const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d{1,3}(\.\d+)?\s*$/.test(v) ? Number(v) : NaN);
  const lat = num(body.lat), lng = num(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    throw err.validation('Точка на карте: неверные координаты', { lat: 'geo' });
  }
  return { lat: r6(lat), lng: r6(lng) };
}

module.exports = { parse, reverse, reverseAt, read, FAR_KM, parseText, resolveLinks, point, distKm, CITY };

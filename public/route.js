/* Порядок объезда курьера вечером — для экрана «Доставка», номеров на наклейках коробок и «Маршрута по N точкам».
   От точки кухни (Настройки → «Точка кухни») едем к ближайшему адресу, от него — к ближайшему следующему,
   затем 2-opt распутывает петли и пересечения. Расстояния — по прямой: для одного города этого хватает.
   Без точки кухни маршрут начинается с первого адреса списка (как раньше — по махалле и адресу).
   Адреса без точки на карте встают сразу за последним адресом той же махалли, иначе — в конец.
   RtRoute.order(items, start, pointOf, districtOf) → новый массив. Работает и в браузере, и в Node (тесты). */
(function (root) {
  'use strict';
  const has = (p) => !!p && p.lat != null && p.lng != null && p.lat !== '' && p.lng !== '' && Number.isFinite(+p.lat) && Number.isFinite(+p.lng);
  /** Расстояние по прямой в «градусах широты» — для сравнения хватает, километры не нужны. */
  function dist(a, b) {
    const k = Math.cos(((+a.lat + +b.lat) / 2) * Math.PI / 180);
    return Math.hypot(+a.lat - +b.lat, (+a.lng - +b.lng) * k);
  }
  /** Ближайший сосед от start (или от первой точки) и 2-opt для пути без возврата. pts — массив {lat,lng,...}. */
  function path(pts, start) {
    if (pts.length < 2) return pts.slice();
    const left = pts.slice(), out = [];
    let cur = start;
    if (!cur) { cur = left.shift(); out.push(cur); }
    while (left.length) {
      let bi = 0;
      for (let i = 1; i < left.length; i++) if (dist(cur, left[i]) < dist(cur, left[bi]) - 1e-12) bi = i;
      cur = left.splice(bi, 1)[0]; out.push(cur);
    }
    // 2-opt: разворачиваем отрезок out[i..j], если путь становится короче; начало — точка кухни (или свободное, если её нет)
    const n = out.length, d = (a, b) => (a && b ? dist(a, b) : 0);
    for (let pass = 0, better = true; better && pass < 50; pass++) {
      better = false;
      for (let i = 0; i < n - 1; i++) {
        const prev = i ? out[i - 1] : start;
        for (let j = i + 1; j < n; j++) {
          const next = out[j + 1];
          const gain = d(prev, out[i]) + d(out[j], next) - d(prev, out[j]) - d(out[i], next);
          if (gain > 1e-9) { const seg = out.slice(i, j + 1).reverse(); out.splice(i, seg.length, ...seg); better = true; }
        }
      }
    }
    return out;
  }
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  function order(items, start, pointOf, districtOf) {
    const st = has(start) ? { lat: +start.lat, lng: +start.lng } : null;
    const withPt = [], without = [];
    for (const it of items) (has(pointOf(it)) ? withPt : without).push(it);
    // точки с одинаковыми координатами (у клиента две подписки) едут вместе — считаем их одной остановкой
    const stops = new Map();
    for (const it of withPt) { const p = pointOf(it), k = (+p.lat).toFixed(5) + ',' + (+p.lng).toFixed(5); if (!stops.has(k)) stops.set(k, { lat: +p.lat, lng: +p.lng, items: [] }); stops.get(k).items.push(it); }
    const out = path([...stops.values()], st).flatMap((s) => s.items);
    for (const it of without) {
      const dk = norm(districtOf(it));
      let at = -1;
      if (dk) for (let i = out.length - 1; i >= 0; i--) if (norm(districtOf(out[i])) === dk) { at = i; break; }
      if (at < 0) out.push(it); else out.splice(at + 1, 0, it);
    }
    return out;
  }
  /** Длина пути по прямой, км (для подсказок и тестов). */
  function km(pts, start) {
    let s = 0, cur = has(start) ? start : null;
    for (const p of pts) { if (cur) s += dist(cur, p); cur = p; }
    return s * 111.32;
  }
  const api = { order, path, dist, km, has };
  root.RtRoute = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

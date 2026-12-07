'use strict';
/* Выбор точки на карте — общий для программы сотрудников и кабинета клиента.
   Карта OpenStreetMap через Leaflet (public/vendor/leaflet): двигается под неподвижной булавкой в центре.
   Адреса Leaflet берутся из <meta name="pp-leaflet-js"> и <meta name="pp-leaflet-css"> страницы.
   window.RtMap = { open(start, { title, toast }) → Promise<{lat,lng}|null>, gps() → Promise<{lat,lng,acc}> } */
(function () {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const P = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  };
  const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
  const CITY = [41.0006, 71.6726]; // центр Намангана

  function gps(o = {}) {
    return new Promise((res, rej) => {
      if (!navigator.geolocation || !window.isSecureContext) { rej(new Error('Геолокация недоступна: откройте Ritmda по адресу с https')); return; }
      navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }),
        (e) => rej(new Error(e.code === 1 ? 'Нет доступа к местоположению — разрешите его для этого сайта в настройках браузера' : e.code === 3 ? 'Не удалось определить место — выйдите на открытое место или включите GPS и попробуйте ещё раз' : 'Не удалось определить место — включите геолокацию (GPS) на телефоне')),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0, ...o });
    });
  }

  let leafP = null;
  function load() {
    if (window.L && window.L.map) return Promise.resolve();
    if (leafP) return leafP;
    const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content;
    const add = (el) => new Promise((res, rej) => { el.onload = res; el.onerror = rej; document.head.appendChild(el); });
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = meta('pp-leaflet-css');
    const js = document.createElement('script'); js.src = meta('pp-leaflet-js');
    leafP = Promise.all([add(css), add(js)]).catch(() => { leafP = null; css.remove(); js.remove(); throw new Error('Не удалось загрузить карту — проверьте интернет'); });
    return leafP;
  }

  /** Окно с картой. start — {lat,lng} или null (тогда центр Намангана). Возвращает {lat,lng} или null, если закрыли. */
  function open(start, opt = {}) {
    const title = opt.title || 'Точка на карте';
    const toast = opt.toast || ((t) => alert(t)); // eslint-disable-line no-alert
    return new Promise((resolve) => {
      load().then(() => {
        const L = window.L;
        const ov = document.createElement('div');
        ov.className = 'mapov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', title);
        ov.innerHTML = `<div class="map-top"><div class="sp"><b>${esc(title)}</b><div class="small mute">Двигайте карту, чтобы острие булавки встало на ворота или подъезд</div></div><button type="button" class="iconbtn" data-m="x" aria-label="Закрыть">${ic('x')}</button></div>
          <div class="map-wrap"><div class="map-el"></div><div class="map-pin" aria-hidden="true"><svg viewBox="0 0 34 46"><path d="M17 44S3 28.4 3 17a14 14 0 0128 0c0 11.4-14 27-14 27z"/><circle cx="17" cy="17" r="5.5"/></svg></div>
          <button type="button" class="map-gps" data-m="gps" aria-label="Где я сейчас" title="Где я сейчас">${ic('target')}</button></div>
          <div class="map-foot"><span class="small mute num" data-m-ll></span><span class="sp"></span><button type="button" class="btn" data-m="x">Отмена</button><button type="button" class="btn pri" data-m="ok">${ic('check', 's')}Сохранить точку</button></div>`;
        document.body.appendChild(ov);
        const map = L.map(ov.querySelector('.map-el'), { zoomControl: true }).setView(start ? [start.lat, start.lng] : CITY, start ? 18 : 13);
        map.attributionControl.setPrefix(false);
        // OpenStreetMap требует адрес сайта в запросе картинки (Referer); у остальных запросов приложения он не уходит
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
        const llEl = ov.querySelector('[data-m-ll]');
        const upd = () => { const c = map.getCenter(); llEl.textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`; };
        map.on('move', upd); upd();
        let acc = null;
        const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(null); } };
        const done = (v) => { document.removeEventListener('keydown', onKey, true); map.remove(); ov.remove(); resolve(v); };
        document.addEventListener('keydown', onKey, true);
        ov.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-m]'); if (!b) return;
          const m = b.dataset.m;
          if (m === 'x') done(null);
          else if (m === 'ok') {
            if (map.getZoom() < 16) { toast('Приблизьте карту, чтобы поставить точку точнее'); map.setZoom(17); return; }
            const c = map.getCenter(); done({ lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) });
          } else if (m === 'gps') {
            b.disabled = true;
            try { const p = await gps(); map.setView([p.lat, p.lng], 18); if (acc) acc.remove(); acc = L.circle([p.lat, p.lng], { radius: Math.max(p.acc, 5), weight: 1, color: '#2e7d32', fillOpacity: 0.12, interactive: false }).addTo(map); } catch (er) { toast(er.message); }
            b.disabled = false;
          }
        });
        requestAnimationFrame(() => map.invalidateSize());
        ov.querySelector('[data-m=ok]').focus();
      }, (e) => { toast(e.message); resolve(null); });
    });
  }

  window.RtMap = { open, gps, load };
})();

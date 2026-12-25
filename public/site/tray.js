// «Рацион на день» на сайте (1.65.0): линейный рисунок Hairline — поднос с пятью контейнерами, крышка открывается под пальцем.
// Ядро — /site/hairline.js (без изменений), фигура — /site/ratsion.js; подписи и цвета задаёт страница (site.css, data-tray).
(function () {
  'use strict';
  const box = document.querySelector('[data-tray]');
  window.hairline = function (fig) {
    if (!box || !window.HL) return;
    const stage = box.querySelector('.tray-stage'), out = box.querySelector('.tray-read');
    let L = {};
    try { L = JSON.parse(box.dataset.tray || '{}'); } catch (_) { /* подписи не пришли — останется текст со страницы */ }
    stage.setAttribute('data-hairline', fig.name);
    box.classList.add('ready'); // без скрипта рисунка нет — и места под него тоже
    const svg = window.HL.mk('svg', { viewBox: '0 0 400 320', 'aria-hidden': 'true', focusable: 'false' }, stage);
    let last = 'rest';
    const read = {
      get textContent() { return last; },
      set textContent(v) {
        last = String(v);
        const i = parseInt(last, 10);
        out.textContent = Number.isInteger(i) && L.meals && L.meals[i] ? L.meals[i] : L.rest || out.textContent;
        box.classList.toggle('on', Number.isInteger(i));
      },
    };
    fig.mount({ stage, svg, read }, fig.range[1]);
    // один круг «невидимой рукой», когда рисунок впервые на экране: видно, что контейнеры открываются
    const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm && fig.tour && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setTimeout(() => window.HL.tour(stage, fig.tour, function () {}), 500);
      }, { threshold: 0.6 });
      io.observe(stage);
    }
  };
})();

/**
 * Заставка при входе (2.4.0) — программа сотрудников и кабинет клиента.
 * Разметка стоит в начале <body> (index.html, my.html), стили — в style.css («заставка при входе»).
 * Подключается в <head> сразу после theme.js: экран с первого кадра тёмный, без белой вспышки.
 *
 * Показывается один раз за сеанс (sessionStorage): при первом открытии программы с экрана телефона или во вкладке.
 * Уходит, как только программа нарисовала первый экран в #app (вход, «Сегодня», кабинет), но не раньше,
 * чем через 0,7 с после того, как заставка появилась на экране (звезда успевает встать на место).
 * Если программа уже готова — касание убирает заставку сразу.
 * Если что-то сломалось при запуске, заставка всё равно уходит через 8 с (и ещё раз — стилями, без скрипта).
 */
(function (root) {
  const doc = root.document, html = doc.documentElement, KEY = 'rt_splash';
  let seen = false;
  try { seen = root.sessionStorage.getItem(KEY) === '1'; } catch (_) { /* приватный режим: показываем */ }
  if (seen) { html.classList.add('nosplash'); return; }

  const calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const MIN = calm ? 0 : 700;
  const now = () => (root.performance && root.performance.now ? root.performance.now() : 0);
  // когда заставка впервые показалась: первый кадр с содержимым, иначе — первый кадр вообще
  let frame = 0;
  if (root.requestAnimationFrame) root.requestAnimationFrame(() => { frame = now(); });
  const shownAt = () => {
    try { const p = root.performance.getEntriesByName('first-contentful-paint')[0]; if (p) return p.startTime; } catch (_) { /* нет данных */ }
    return frame || now();
  };
  // полоса браузера и статус-бар — тёмные, пока на экране заставка; потом — снова под тему
  const tc = doc.querySelector('meta[name="theme-color"]'), tcWas = tc && tc.getAttribute('content');
  if (tc) tc.setAttribute('content', '#0c1410');

  let ready = false, gone = false;
  function hide() {
    if (gone) return;
    gone = true;
    try { root.sessionStorage.setItem(KEY, '1'); } catch (_) { /* не запомнили — покажем в следующий раз */ }
    if (tc) tc.setAttribute('content', root.RtTheme ? (root.RtTheme.dark ? '#0c1410' : '#eef2ea') : tcWas);
    const el = doc.getElementById('splash');
    if (!el) return;
    el.classList.add('out');
    setTimeout(() => el.remove(), calm ? 0 : 360);
  }
  function whenReady() {
    if (ready) return;
    ready = true;
    setTimeout(hide, Math.max(0, shownAt() + MIN - now()));
  }
  doc.addEventListener('DOMContentLoaded', () => {
    const el = doc.getElementById('splash'), app = doc.getElementById('app');
    if (!el || !app) return hide();
    el.addEventListener('pointerdown', () => { if (ready) hide(); });
    setTimeout(hide, 8000);
    if (app.firstElementChild) return whenReady();
    const mo = new MutationObserver(() => { if (app.firstElementChild) { mo.disconnect(); whenReady(); } });
    mo.observe(app, { childList: true });
  });
  root.RtSplash = { hide };
})(window);

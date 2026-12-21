/* Ritmo: движение и отклик — общее для программы сотрудников (index.html) и кабинета клиента (my.html).
 * Длительности и плавности — переменные --dur-* и --ease-* в style.css; здесь только то, что требует JS:
 *  - окна (#sheet): плавно открываются и закрываются, повторное нажатие на середине разворачивает движение;
 *  - индикатор загрузки на кнопке, если сервер отвечает дольше 0,3 с;
 *  - встряхивание формы при неверном коде или пароле;
 *  - значок «готово» на кнопке после копирования, «подпрыгивание» цифры на колокольчике.
 * Системная настройка «уменьшить движение» выключает всё, кроме индикатора загрузки. */
(function () {
  'use strict';
  const reduce = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const EXIT_MS = 200; // = --dur-exit
  const timers = new WeakMap();

  /** Показать окно: из скрытого — с движением; если оно как раз закрывается — развернуть обратно. */
  function show(w) {
    if (!w) return;
    clearTimeout(timers.get(w));
    const was = w.hidden;
    w.hidden = false;
    w.classList.remove('out');
    if (was) void w.offsetWidth; // начальное положение, чтобы переход сработал
    w.classList.add('on');
  }
  /** Закрыть окно с коротким уходом; done — когда скрыто совсем (очистить содержимое и т. п.). */
  function hide(w, done) {
    if (!w || w.hidden) { if (done) done(); return; }
    clearTimeout(timers.get(w));
    w.classList.remove('on');
    if (reduce()) { w.classList.remove('out'); w.hidden = true; if (done) done(); return; }
    w.classList.add('out');
    timers.set(w, setTimeout(() => { w.hidden = true; w.classList.remove('out'); if (done) done(); }, EXIT_MS));
  }
  /** Окно открыто (не скрыто и не закрывается). */
  const isOpen = (w) => !!w && !w.hidden && !w.classList.contains('out');

  /* Индикатор загрузки: кнопку, которую только что нажали, запоминаем; если следующий запрос к серверу
     (не GET — то есть действие) идёт дольше 0,3 с, на ней появляется крутилка. */
  let armed = null, armedAt = 0, lastEl = null;
  function arm(el) {
    const b = el && el.closest ? el.closest('button, a.btn, .btn') : null;
    if (b) { armed = b; armedAt = Date.now(); lastEl = b; }
  }
  /** Кнопка, нажатая последней (для значка «готово» после копирования). */
  const last = () => (lastEl && lastEl.isConnected ? lastEl : null);
  function busy(method) {
    if (!armed || String(method).toUpperCase() === 'GET' || Date.now() - armedAt > 4000) return null;
    const b = armed; armed = null;
    const t = setTimeout(() => { if (b.isConnected) { b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); } }, 300);
    return () => { clearTimeout(t); b.classList.remove('busy'); b.removeAttribute('aria-busy'); };
  }

  /** Встряхнуть форму или карточку: неверный код, неверный пароль. Ошибка всё равно показывается текстом. */
  function shake(el) {
    if (!el || reduce()) return;
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
  }

  /** После копирования значок на кнопке на 1,5 с становится галочкой. */
  const CHECK = '<svg class="i s" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function done(btn) {
    if (!btn || !btn.isConnected || btn.classList.contains('did')) return;
    const svg = btn.querySelector('svg');
    const was = svg ? svg.outerHTML : null;
    if (svg) svg.outerHTML = CHECK; else btn.insertAdjacentHTML('afterbegin', CHECK);
    btn.classList.add('did');
    setTimeout(() => {
      if (!btn.isConnected) return;
      const now = btn.querySelector('svg');
      if (now) { if (was) now.outerHTML = was; else now.remove(); }
      btn.classList.remove('did');
    }, 1500);
  }

  /** Цифра на колокольчике выросла — коротко «подпрыгнуть». */
  function bump(el) {
    if (!el || reduce()) return;
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
    el.addEventListener('animationend', () => el.classList.remove('bump'), { once: true });
  }

  // какую кнопку нажали — запоминаем сами, без правок в обработчиках программ
  document.addEventListener('click', (e) => arm(e.target), true);
  document.addEventListener('submit', (e) => arm(e.submitter || (e.target.querySelector && e.target.querySelector('[type=submit]'))), true);

  window.RtMotion = { show, hide, isOpen, arm, last, busy, shake, done, bump, reduce };
})();

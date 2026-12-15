/* Ritmo: заметные эффекты кабинета — праздничный «салют» из конфетти и счётчики, которые набегают до нового числа.
   Без библиотек: элементы и Web Animations API (CSP разрешает). «Уменьшить движение» в телефоне — эффектов нет. */
(function (root) {
  'use strict';
  const doc = root.document;
  const calm = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const COLORS = ['#b5e36b', '#8fd16a', '#ffd166', '#ff8fa3', '#7cc6fe', '#ffffff', '#f6a54a'];
  const rnd = (a, b) => a + Math.random() * (b - a);

  /** Салют из точки (x, y): n частиц разлетаются вверх и в стороны и падают. */
  function burst(x, y, n = 34) {
    if (!doc || !doc.body || calm()) return;
    const box = doc.createElement('div');
    box.className = 'fxl'; box.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(box);
    let left = n;
    for (let i = 0; i < n; i++) {
      const p = doc.createElement('i');
      p.className = 'fxp' + (i % 3 === 0 ? ' r' : '');
      p.style.left = x + 'px'; p.style.top = y + 'px';
      p.style.background = COLORS[i % COLORS.length];
      box.appendChild(p);
      const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05), v = rnd(120, 300), dx = Math.cos(a) * v, dy = Math.sin(a) * v;
      const rot = rnd(-540, 540), dur = rnd(900, 1500);
      // вверх и в стороны с торможением, потом падение с ускорением; гаснет только в конце
      const anim = p.animate([
        { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1, easing: 'cubic-bezier(.2,.8,.35,1)' },
        { transform: `translate(calc(-50% + ${dx * 0.8}px), calc(-50% + ${dy * 0.8}px)) rotate(${rot * 0.5}deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(.45,0,.9,.55)' },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy * 0.55 + 240}px)) rotate(${rot * 0.85}deg)`, opacity: 1, offset: 0.8 },
        { transform: `translate(calc(-50% + ${dx * 1.05}px), calc(-50% + ${dy * 0.45 + 300}px)) rotate(${rot}deg)`, opacity: 0 },
      ], { duration: dur, fill: 'forwards' });
      anim.onfinish = () => { p.remove(); if (--left === 0) box.remove(); };
    }
    setTimeout(() => box.remove(), 2200); // на случай, если анимации не закончились (вкладка ушла в фон)
  }
  /** Салют над элементом (или из центра экрана). */
  function celebrate(el, n) {
    const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const x = r && r.width ? r.left + r.width / 2 : root.innerWidth / 2;
    const y = r && r.height ? r.top + r.height / 2 : root.innerHeight * 0.42;
    burst(x, y, n);
  }
  /** Число набегает до data-count (от data-from или от нуля). fmt — как показывать число. */
  function count(el, fmt = String) {
    const to = Number(el.dataset.count), from = Number(el.dataset.from || 0);
    delete el.dataset.from;
    if (!Number.isFinite(to) || calm() || to === from) { el.textContent = fmt(to); return; }
    const t0 = root.performance.now(), dur = Math.min(1100, 500 + Math.abs(to - from) * 0.4);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(Math.round(from + (to - from) * e));
      if (k < 1 && el.isConnected) root.requestAnimationFrame(step);
    };
    el.textContent = fmt(from);
    root.requestAnimationFrame(step);
  }
  root.RtFx = { burst, celebrate, count, calm };
})(typeof globalThis !== 'undefined' ? globalThis : this);

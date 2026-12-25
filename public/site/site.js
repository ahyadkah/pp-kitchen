// Ritmo — сайт ritmo-food.uz. Без этого файла всё работает (подбор рациона перезагружает страницу);
// с ним ответ подбора приходит без перезагрузки.
(function () {
  'use strict';
  // в шапке отмечаем раздел, который сейчас на экране
  const links = [...document.querySelectorAll('.links a[href^="#"]')];
  if (links.length && 'IntersectionObserver' in window) {
    const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
    const seen = new Map();
    const io = new IntersectionObserver((list) => {
      for (const e of list) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
      let best = null, r = 0;
      for (const [id, v] of seen) if (v > r) { r = v; best = id; }
      for (const [id, a] of byId) { if (id === best) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
    }, { rootMargin: '-30% 0px -50% 0px', threshold: [0, 0.01, 0.25, 0.5] });
    for (const id of byId.keys()) { const el = document.getElementById(id); if (el) io.observe(el); }
  }
})();
(function () {
  'use strict';
  // подбор рациона по шагам (1.65.0): цель → о себе → активность → ответ; без скрипта форма видна целиком
  const form = document.querySelector('form[data-pick]');
  if (!form) return;
  const steps = [...form.querySelectorAll('[data-step]')], top = form.querySelector('.wiz-top');
  if (steps.length !== 3 || !top) return;
  const bars = [...top.querySelectorAll('.wiz-bar i')], nEl = top.querySelector('[data-wiz-n]'), back = top.querySelector('[data-wiz-back]');
  let labels = [];
  try { labels = JSON.parse(form.dataset.steps || '[]'); } catch (_) { /* подписи шагов не пришли */ }
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cur = -1;
  function go(i, focus) {
    i = Math.max(0, Math.min(2, i));
    const d = i > cur ? 1 : -1;
    steps.forEach((s, k) => { s.hidden = k !== i; });
    // вперёд — справа, назад — слева
    if (cur >= 0 && i !== cur && !calm() && steps[i].animate) steps[i].animate([{ translate: `${d * 32}px 0`, opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
    cur = i;
    bars.forEach((b, k) => b.classList.toggle('on', k <= i));
    nEl.textContent = labels[i] || '';
    back.hidden = i === 0;
    form.dataset.at = String(i);
    if (focus) { const f = steps[i].querySelector('input:checked, input'); if (f) f.focus({ preventScroll: true }); }
  }
  form.classList.add('wiz'); top.hidden = false;
  go(+form.dataset.start || 0, false);
  // цель и активность — одним нажатием: выбрали (даже уже отмеченное) — дальше. Стрелки на клавиатуре только выбирают,
  // дальше — по Enter (клик стрелками приходит с detail 0, пальцем и мышью — 1)
  const pickNext = (r) => {
    if (r.name === 'goal' && cur === 0) setTimeout(() => go(1, true), 160);
    if (r.name === 'activity' && cur === 2) setTimeout(() => { if (form.requestSubmit) form.requestSubmit(); else form.submit(); }, 160);
  };
  form.addEventListener('click', (e) => { const r = e.target.closest('input[type="radio"]'); if (r && e.detail > 0) pickNext(r); });
  form.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('input[type="radio"]'); if (r && e.key === 'Enter') { e.preventDefault(); pickNext(r); } });
  form.querySelector('[data-wiz-next]').addEventListener('click', () => go(2, true));
  back.addEventListener('click', () => go(cur - 1, true));
})();
(function () {
  'use strict';
  const form = document.querySelector('form[data-pick]');
  const out = document.getElementById('pick-out');
  if (!form || !out || !window.fetch || !window.URLSearchParams) return;
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = new URLSearchParams(new FormData(form));
    q.set('lang', form.dataset.lang || 'ru');
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    form.setAttribute('aria-busy', 'true');
    // ответ дольше 0,3 с — крутилка на кнопке, чтобы было видно: подбираем
    const slow = setTimeout(() => { if (btn) btn.classList.add('busy'); }, 300);
    try {
      const r = await fetch('/api/site/pick?' + q.toString(), { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      out.innerHTML = j.html;
      const res = out.querySelector('.res');
      if (res) {
        res.classList.add('rise'); // ответ мягко поднимается на место
        res.focus({ preventScroll: true });
        const b = res.getBoundingClientRect();
        if (b.top < 80 || b.top > window.innerHeight - 120) res.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
      }
    } catch (_) {
      form.submit(); // нет связи с сервером по fetch — обычная отправка формы
    } finally {
      clearTimeout(slow); if (btn) btn.classList.remove('busy');
      if (btn) btn.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
})();
(function () {
  'use strict';
  // выбор языка: список закрывается нажатием мимо него и клавишей Esc
  const pk = document.querySelector('details.lpick');
  if (!pk) return;
  document.addEventListener('click', (e) => { if (pk.open && !pk.contains(e.target)) pk.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pk.open) { pk.open = false; pk.querySelector('summary').focus(); } });
  // список не уходит за край экрана: сдвигаем внутрь, если не помещается
  pk.addEventListener('toggle', () => {
    const m = pk.querySelector('.lmenu'); if (!m) return;
    m.style.translate = '';
    if (!pk.open) return;
    const r = m.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.right > vw - 8) dx = vw - 8 - r.right;
    if (r.left + dx < 8) dx = 8 - r.left;
    if (dx) m.style.translate = Math.round(dx) + 'px 0';
  });
})();
(function () {
  'use strict';
  // карусели на телефоне (рационы, шаги, фото): точки под лентой показывают, какая карточка на экране
  for (const car of document.querySelectorAll('.car')) {
    const box = car.nextElementSibling;
    if (!box || !box.classList.contains('dots')) continue;
    const dots = [...box.children];
    let raf = 0;
    const mark = () => {
      raf = 0;
      const first = car.firstElementChild;
      if (!first) return;
      const step = first.getBoundingClientRect().width + (parseFloat(getComputedStyle(car).columnGap) || 0);
      let i = step ? Math.round(car.scrollLeft / step) : 0;
      if (car.scrollLeft + car.clientWidth >= car.scrollWidth - 4) i = dots.length - 1; // доехали до конца ленты
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
    };
    car.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(mark); }, { passive: true });
  }
})();

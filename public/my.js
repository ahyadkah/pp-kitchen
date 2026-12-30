// Ritmo: личный кабинет клиента (ritmo-app.uz; старый адрес /my тоже работает). Вход по коду из SMS; данные приходят с сервера (/api/my).
'use strict';
(() => {
/* ================= утилиты ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NB = ' ';
const DAY = 86400000;
const addD = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const wd = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const dd = (d) => +d.slice(8, 10);
const mm = (d) => +d.slice(5, 7) - 1;
const fdl = (d) => `${dd(d)}${NB}${MON[mm(d)]}`;
const fds = (d) => `${dd(d)}${NB}${MONS[mm(d)]}`;
const nf = (n) => { const v = Math.round(+n || 0); return (v < 0 ? '−' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, NB); };
const sum = (n) => `${nf(n)}${NB}сум`;
const plural = (n, a, b, c) => { const m = Math.abs(n) % 100, k = m % 10; return m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c; };
const dn = (n) => `${n}${NB}${plural(n, 'день', 'дня', 'дней')}`;
const kgf = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
/** Кольцо «осталось N из M дней» (2.0.0, вид «Ритм»): дуга — сколько дней питания впереди, при входе рисуется от нуля. */
function daysRing(left, total) {
  const part = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return `<div class="dring" role="img" aria-label="Осталось ${left} из ${total}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="bg" cx="50" cy="50" r="42"/>${part > 0 ? `<circle class="fg" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="${(part * 100).toFixed(1)} 100" transform="rotate(-90 50 50)"/>` : ''}</svg><div class="rv"><b data-count="${left}">${left}</b><span>из ${total} ${plural(total, 'дня', 'дней', 'дней')}</span></div></div>`;
}
/** Вес за месяц (2.0.0): линия по записям за 30 дней и изменение от первой записи месяца. null — если записей меньше двух. */
function wSpark(ws, T) {
  const a = (ws || []).filter((w) => w.date >= addD(T, -30) && w.date <= T).sort((x, y) => x.date.localeCompare(y.date));
  if (a.length < 2) return null;
  const W = 120, H = 44, lo = Math.min(...a.map((w) => w.kg)), hi = Math.max(...a.map((w) => w.kg)), rg = Math.max(hi - lo, 0.6);
  const t0 = Date.parse(a[0].date), sp = Math.max(Date.parse(a[a.length - 1].date) - t0, 864e5);
  const pts = a.map((w) => [4 + (Date.parse(w.date) - t0) / sp * (W - 8), 5 + (hi - w.kg) / rg * (H - 10) + (rg - (hi - lo)) / rg * (H - 10) / 2]);
  const d = a[a.length - 1].kg - a[0].kg, end = pts[pts.length - 1];
  return { d, svg: `<svg class="wspark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline pathLength="100" points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/><circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="3.5"/></svg>`,
    txt: Math.abs(d) < 0.05 ? 'без изменений за месяц' : `${d < 0 ? '−' : '+'}${kgf(Math.abs(d))} кг за месяц` };
}
const daysTxt = (ds) => (ds.length === 1 ? fds(ds[0]) : ds.slice(0, -1).map(dd).join(', ') + ' и ' + fds(ds[ds.length - 1]));
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
/** Маска номера при входе: +998 90 123 45 67. Код страны подставляется сам, пробелы — по ходу ввода. Вставленный номер
    в любом виде (998…, +998…, 90…) приводится к этому виду. Возвращает значение поля и сколько цифр номера (без 998) в нём. */
function phoneMask(raw) {
  const s = String(raw || ''), all = s.replace(/\D/g, '');
  const cc = all.startsWith('998') && (all.length > 9 || /^\s*\+\s*9/.test(s)); // «+998 9…» при наборе или «998…» целиком
  const d = (cc ? all.slice(3) : all).slice(0, 9);
  return { v: '+998 ' + [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' '), cc, n: d.length };
}
/** Поле телефона: переформатировать и вернуть курсор после той же цифры, на которой он был. */
function phoneInput(t) {
  const at = t.selectionStart ?? t.value.length, m = phoneMask(t.value);
  const wasEnd = at >= t.value.length;
  let k = Math.max(0, t.value.slice(0, at).replace(/\D/g, '').length - (m.cc ? 3 : 0)); // цифр номера до курсора
  t.value = m.v;
  let pos = 5;
  if (wasEnd) pos = m.v.length;
  else for (; pos < m.v.length && k > 0; pos++) if (/\d/.test(m.v[pos])) k--;
  try { t.setSelectionRange(pos, pos); } catch (_) {}
}
const fmtPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '998' + d; return d.length === 12 ? `+${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : String(p || ''); };
const telHref = (p) => 'tel:' + String(p || '').replace(/[^+\d]/g, '');
const tgHref = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '998' + d; return 'https://t.me/+' + d; };
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* приватный режим */ } };

const P = {
  sub: '<path d="M4 7h16v13H4z"/><path d="M8 3v4M16 3v4M4 11h16"/>',
  weight: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 10a3.5 3.5 0 017 0"/><path d="M12 10l1.5-2"/>',
  buy: '<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6a3 3 0 016 0v2"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 004 0"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A16 16 0 014 5a1 1 0 011-1z"/>',
  send: '<path d="M21 3L3 10.5l7 2.5 2.5 7z"/><path d="M10 13l11-10"/>',
  truck: '<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  shield: '<path d="M12 3l7 3v6c0 4.4-3 8.1-7 9-4-.9-7-4.6-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  logout: '<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  down: '<path d="M7 10l5 5 5-5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  fit: '<path d="M3 10v4M6 8v8M18 8v8M21 10v4M6 12h12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  vol: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/>',
  moon: '<path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  food: '<path d="M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10"/><path d="M17 21V3c-2 1.5-3 4-3 7v3h3"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M16 14.5h2"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
/** Логотип — как в программе: в шапке надпись «ritmo.», на экране входа — ещё и значок «r». */
const brand = '<span class="brand"><span class="mark" aria-hidden="true"><svg viewBox="0 0 100 100"><rect width="100" height="100" rx="23" fill="#0c1410"/><polygon points="50.00,15.00 60.25,25.25 74.75,25.25 74.75,39.75 85.00,50.00 74.75,60.25 74.75,74.75 60.25,74.75 50.00,85.00 39.75,74.75 25.25,74.75 25.25,60.25 15.00,50.00 25.25,39.75 25.25,25.25 39.75,25.25" fill="none" stroke="#eef3e8" stroke-width="6.00" stroke-linejoin="round"/><polygon points="56.51,34.29 59.20,40.80 65.71,43.49 63.01,50.00 65.71,56.51 59.20,59.20 56.51,65.71 50.00,63.01 43.49,65.71 40.80,59.20 34.29,56.51 36.99,50.00 34.29,43.49 40.80,40.80 43.49,34.29 50.00,36.99" fill="#c6f432"/></svg></span><span class="wm">ritmo<b>.</b></span></span>';
const wordmark = '<span class="brand"><span class="wm">ritmo<b>.</b></span></span>';

/** Рационы: что входит в день и для чего (названия и калории приходят с сервера). */
const PLAN_D = { mini: 'Мягкое снижение веса', lite: 'Снижение веса', bal: 'Баланс и поддержание формы', bal2: 'Поддержание при активном дне', sport: 'Для тренировок', max: 'Много движения и набор', mass: 'Набор массы', ou: 'Обед и ужин', brk: 'Завтрак и перекус' };
const MEALS_T = { mini: 'завтрак, перекус, обед, ужин', lite: 'завтрак, перекус, обед, ужин', ou: 'обед и ужин', brk: 'завтрак и перекус' };
const mealsOf = (k) => MEALS_T[k] || 'завтрак, перекус, обед, полдник, ужин';

/* ================= язык ================= */
// Тексты здесь — по-русски; на узбекский и английский их переводит public/i18n.js прямо на странице.
// Имена, адреса и другие данные клиента помечены data-raw — их не переводим.
const I18 = window.RtI18n || { lang: 'ru', LANGS: { ru: 'Русский' }, ready: () => Promise.resolve(), set() {}, tr: (s) => s };
/* Язык — кнопка в шапке (глобус и RU, UZ, ЎЗ, EN) и своё меню в стиле программы, как выпадающие списки у владельца. */
const LCODE = { ru: 'RU', uz: 'UZ', uzc: 'ЎЗ', en: 'EN' };
const langSel = () => (Object.keys(I18.LANGS).length > 1 ? `<button type="button" class="lsel" data-act="langmenu" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(I18.tr('Язык') + ': ' + (I18.LANGS[I18.lang] || ''))}">${ic('globe')}<span class="lc" data-raw>${LCODE[I18.lang] || I18.lang.toUpperCase()}</span>${ic('down', 'dn')}</button>` : '');
const LM = { el: null, btn: null };
function langClose(focusBack) {
  if (!LM.el) return;
  LM.el.remove(); LM.el = null;
  if (LM.btn) { LM.btn.setAttribute('aria-expanded', 'false'); if (focusBack && document.contains(LM.btn)) LM.btn.focus(); }
  LM.btn = null;
}
function langOpen(btn) {
  if (LM.el) { const same = LM.btn === btn; langClose(); if (same) return; }
  const m = document.createElement('div');
  m.className = 'dd-menu lmenu'; m.setAttribute('role', 'listbox'); m.setAttribute('aria-label', I18.tr('Язык кабинета, SMS и уведомлений'));
  m.innerHTML = `<div class="lm-h">${esc(I18.tr('Язык кабинета, SMS и уведомлений'))}</div>` + Object.entries(I18.LANGS).map(([k, n]) => {
    const on = k === I18.lang;
    return `<div class="dd-opt${on ? ' sel' : ''}" role="option" tabindex="-1" aria-selected="${on}" data-l="${k}"><span data-raw lang="${k === 'uzc' ? 'uz-Cyrl' : k}">${esc(n)}</span><small data-raw>${LCODE[k] || k.toUpperCase()}</small>${on ? ic('check', 's') : '<i class="ck"></i>'}</div>`;
  }).join('');
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(), w = m.offsetWidth, vw = document.documentElement.clientWidth;
  m.style.top = Math.round(r.bottom + 8) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(r.right - w, vw - w - 8))) + 'px';
  m.style.transformOrigin = `${Math.round(r.left + r.width / 2 - parseFloat(m.style.left))}px 0`; // меню вырастает из кнопки
  LM.el = m; LM.btn = btn; btn.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => m.classList.add('in'));
  const cur = m.querySelector('.dd-opt.sel') || m.querySelector('.dd-opt'); if (cur) cur.focus({ preventScroll: true });
  m.addEventListener('click', (e) => { const o = e.target.closest('.dd-opt'); if (o) langPick(o.dataset.l); });
  m.addEventListener('keydown', (e) => {
    const opts = [...m.querySelectorAll('.dd-opt')], i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[Math.min(opts.length - 1, i + 1)].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(0, i - 1)].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); opts[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); opts[opts.length - 1].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) langPick(opts[i].dataset.l); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); langClose(true); }
    else if (e.key === 'Tab') langClose();
  });
}
async function langPick(l) {
  if (!I18.LANGS[l]) return;
  if (l === I18.lang) return langClose(true);
  if (LM.el) LM.el.classList.add('busy');
  if (S.d) await api('POST', '/api/my/lang', { lang: l }).catch(() => {}); // запоминаем у клиента — SMS и уведомления тоже придут на этом языке
  I18.set(l);
}
document.addEventListener('pointerdown', (e) => { if (LM.el && !LM.el.contains(e.target) && !(LM.btn && LM.btn.contains(e.target))) langClose(); }, true);
window.addEventListener('resize', () => langClose());

/* ================= сервер ================= */
/** Запрос к серверу; если это действие и ответ дольше 0,3 с — крутилка на нажатой кнопке (public/motion.js). */
async function api(method, url, body) {
  const stop = window.RtMotion ? RtMotion.busy(method) : null;
  try { return await api0(method, url, body); } finally { if (stop) stop(); }
}
async function api0(method, url, body) {
  let r;
  try {
    r = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-PP-CSRF': '1' }, body: body ? JSON.stringify(body) : undefined });
  } catch (_) { throw Object.assign(new Error('Нет связи с сервером. Проверьте интернет'), { code: 'offline' }); }
  let data = null;
  try { data = await r.json(); } catch (_) { /* не JSON */ }
  if (!r.ok) {
    const e = new Error((data && data.error && data.error.message) || `Ошибка ${r.status}`);
    Object.assign(e, { code: data && data.error && data.error.code, status: r.status, retry: data && data.error && data.error.retry });
    throw e;
  }
  return data;
}

/* ================= состояние ================= */
/* Адрес кабинета — ritmo-app.uz (с 1.53.0). Старый /my тоже открывает кабинет: в приложении, установленном с /my,
   остаёмся на /my, чтобы не выйти за его пределы. Возврат из Payme и Click — /paid/1001 (раньше /my/paid/1001). */
const HOME = /^\/my(\/|$)/.test(location.pathname) && !/^\/my\/paid\//.test(location.pathname) ? '/my' : '/';
let paidNo = (location.pathname.match(/^\/(?:my\/)?paid\/(\d+)/) || [])[1] || null;
/* Ссылка с сайта ritmo-food.uz: ritmo-app.uz/?plan=bal&lang=uz — язык сайта, а после входа сразу «Купить» с этим рационом
   (?buy=1 — «Купить» без выбранного рациона). */
let wantPlan = null;
(() => {
  let q = null;
  try { q = new URLSearchParams(location.search); } catch (_) { return; }
  const l = q.get('lang'), p = q.get('plan');
  if (l && I18.LANGS[l] && l !== I18.lang) I18.set(l, false); // до I18.ready(): словарь грузится уже для нового языка
  if (p && /^[a-z0-9]{2,12}$/.test(p)) { wantPlan = p; lsSet('rt_tab', 'buy'); } else if (q.get('buy') === '1') lsSet('rt_tab', 'buy');
  if ((location.search || location.pathname !== HOME) && !paidNo) history.replaceState(null, '', HOME);
})();
const S = { d: null, tab: ['weight', 'fit'].includes(lsGet('rt_tab')) ? 'home' : lsGet('rt_tab') || 'home', cid: lsGet('rt_cid'), buy: null, adv: '', login: { phone: lsGet('rt_phone') || '', step: 'phone', until: 0, test: false },
  f: null, fv: lsGet('rt_fv') || 'over', fd: null, fdays: {} };
const app = $('#app');
/* Фитнес-трекер — public/myfit.js (экраны) и public/fitdata.js (база продуктов, упражнения). */
function relogin() { S.d = null; S.login.step = 'phone'; closeSheet(); renderLogin(); }
const FIT = window.RtFitUI && window.RtFit ? window.RtFitUI({ S, $, $$, esc, ic, api, toast, sheet, closeSheet, nf, kgf, fds, fdl, addD, wd, WD, NB, I18, plural, redraw: () => redraw(), go: (t, k) => go(t, k), lsSet, relogin, hintCard: () => hintCard(), daysRing: (l, t) => daysRing(l, t), wSpark: (w, t) => wSpark(w, t), daysTxt: (d) => daysTxt(d) }) : null;
let toastT = null;
function toast(t, ms = 3200) {
  let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms);
}
async function load() {
  try {
    S.d = await api('GET', '/api/my' + (S.cid ? '?cid=' + encodeURIComponent(S.cid) : ''));
  } catch (e) {
    if (e.status === 401) { S.d = null; return renderLogin(); }
    app.innerHTML = `<div class="auth"><div class="box">${brand}<p>${esc(e.message)}</p><button class="btn pri" data-act="retry" type="button">Повторить</button></div></div>`;
    return;
  }
  S.cid = S.d.cid; lsSet('rt_cid', S.cid);
  if (!S.d.cid) return renderRegister();
  if (FIT) FIT.reset();
  render();
  // вернулись из Payme или Click (в том числе после входа): показываем, прошла ли оплата
  if (paidNo) { const n = paidNo; paidNo = null; paidFlow(n); }
}

/* ================= вход ================= */
function renderLogin() {
  document.documentElement.classList.remove('sheet-open');
  const L = S.login;
  const left = Math.max(0, Math.ceil((L.until - Date.now()) / 1000));
  app.innerHTML = `<div class="auth"><div class="box">
    <div class="atop">${brand}${langSel()}</div>
    <div><h1 class="ah">Личный кабинет</h1><p class="mute">Подписка, доставка, фитнес-трекер и оплата — в одном месте.</p></div>
    ${L.step === 'phone' ? `<form class="stack" data-form="phone" novalidate>
      <label class="f">Номер телефона<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+998 90 123 45 67" value="${esc(L.phone ? phoneMask(L.phone).v : '')}" required></label>
      <p class="err" id="err" hidden></p>
      <button class="btn pri block" type="submit">Получить код в SMS</button>
      <p class="hint">Номер — тот же, что вы оставляли при заказе. Впервые у нас? После входа заполните имя — адрес нужен, только если заказываете питание.</p>
      <p class="consent"><a href="/privacy?lang=${esc(I18.lang)}" target="_blank" rel="noopener">Входя в кабинет, вы соглашаетесь с политикой конфиденциальности</a></p>
      <p class="staffin"><a href="/staff">Вход для сотрудников</a></p>
    </form>` : `<form class="stack" data-form="code" novalidate>
      <p>Отправили код на <b class="nw">${esc(fmtPhone(L.phone))}</b></p>
      <label class="f">Код из SMS<input name="code" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" required></label>
      <p class="err" id="err" hidden></p>
      <button class="btn pri block" type="submit">Войти</button>
      <div class="row split"><button class="btn ghost sm" type="button" data-act="phone">Другой номер</button>
        <button class="btn ghost sm" type="button" data-act="resend" id="resend"${left ? ' disabled' : ''}>${left ? `Новый код через ${left} с` : 'Прислать новый код'}</button></div>
      ${L.test ? '<p class="warnbox small">SMS-шлюз ещё в тестовом режиме: сообщения не уходят, код виден владельцу в программе — «Настройки» → «SMS клиентам» → журнал.</p>' : ''}
    </form>`}
  </div></div>`;
  const inp = $('input', app); if (inp) { inp.focus(); if (inp.name === 'phone') phoneFocus(inp); }
  if (L.step === 'code') tickResend();
}
let resendT = null;
function tickResend() {
  clearInterval(resendT);
  resendT = setInterval(() => {
    const b = $('#resend'); if (!b) return clearInterval(resendT);
    const left = Math.max(0, Math.ceil((S.login.until - Date.now()) / 1000));
    b.disabled = left > 0; b.textContent = left ? `Новый код через ${left} с` : 'Прислать новый код';
    if (!left) clearInterval(resendT);
  }, 1000);
}
function showErr(m) { const e = $('#err'); if (e) { e.textContent = m; e.hidden = !m; if (m && window.RtMotion) RtMotion.shake(e.closest('.auth form') || e.closest('form')); } else if (m) toast(m); }
async function sendCode(phone) {
  const L = S.login;
  try {
    const r = await api('POST', '/api/my/code', { phone, lang: I18.lang });
    Object.assign(L, { phone, step: 'code', until: Date.now() + (r.retry || 60) * 1000, test: !!r.test });
    lsSet('rt_phone', phone);
    renderLogin();
  } catch (e) {
    if (e.retry && L.step === 'code') { L.until = Date.now() + e.retry * 1000; tickResend(); }
    showErr(e.message);
  }
}

/* ================= регистрация (новый номер) ================= */
/* Точка на карте при регистрации: окно с картой — public/mappick.js; адрес по точке подставляем в пустые поля. */
const geoStTxt = (p) => (p ? `<span class="geo-ok">${ic('check', 's')}<b>Дом отмечен на карте</b></span><span class="small mute num">${(+p.lat).toFixed(5)}, ${(+p.lng).toFixed(5)}</span>`
  : '<span class="mute">Не обязательно, но так курьер быстрее найдёт вас. Без точки — ищет по адресу и ориентиру.</span>');
async function geoPick(box) {
  const f0 = box.closest('form'), cur = f0.elements.lat.value && f0.elements.lng.value ? { lat: +f0.elements.lat.value, lng: +f0.elements.lng.value } : null;
  if (!window.RtMap) return toast('Не удалось загрузить карту — обновите страницу');
  const p = await window.RtMap.open(cur, { title: 'Ваш дом на карте', toast });
  if (!p) return;
  // форма могла перерисоваться, пока была открыта карта, — тогда ставим точку в ту, что сейчас на экране (1.64.1)
  if (!document.contains(box)) box = $('[data-geo]');
  if (!box || !box.closest('form')) return;
  const f = box.closest('form'), la = f.elements.lat, ln = f.elements.lng;
  la.value = p.lat; ln.value = p.lng;
  box.classList.add('set'); $('[data-geo-st]', box).innerHTML = geoStTxt(p); $('[data-geo-btn]', box).textContent = 'Изменить точку';
  const sug = $('[data-geo-sug]', box); sug.hidden = true;
  let r; try { r = await api('GET', `/api/my/geo/reverse?lat=${p.lat}&lng=${p.lng}`); } catch (_) { return; }
  if (!r || !r.ok || (!r.district && !r.addr) || +la.value !== p.lat || +ln.value !== p.lng || !document.contains(box)) return;
  const dEl = f.elements.district, aEl = f.elements.addr;
  if (!dEl.value.trim() && !aEl.value.trim()) {
    if (r.district) dEl.value = r.district;
    if (r.addr) aEl.value = r.addr;
    sug.innerHTML = `${ic('check', 's')}<span>Адрес подставлен по карте — проверьте и допишите дом и квартиру</span>`;
  } else {
    sug.innerHTML = `<span class="sp">По карте: <b data-raw>${esc([r.district, r.addr].filter(Boolean).join(', '))}</b></span><button type="button" class="btn sm" data-act="geofill" data-d="${esc(r.district)}" data-a="${esc(r.addr)}">Подставить в адрес</button>`;
  }
  sug.hidden = false;
}
function renderRegister() {
  app.innerHTML = `<div class="auth"><div class="box">
    <div class="atop">${brand}${langSel()}</div>
    <div><h1 class="ah">Давайте познакомимся</h1><p class="mute">Номер ${esc(S.d.phone)} у нас впервые.</p></div>
    ${S.d.signup ? `<form class="form" data-form="register" novalidate>
      ${FIT ? `<div class="f wide">Что вам нужно<div class="seg regmode" role="radiogroup"><label class="btn"><input type="radio" class="vh" name="mode" value="food" checked><span>Питание Ritmo</span><span class="hint">и трекер к нему</span></label>
        <label class="btn"><input type="radio" class="vh" name="mode" value="fit"><span>Только фитнес-трекер</span><span class="hint">адрес не нужен</span></label></div></div>` : ''}
      <label class="f">Имя<input name="first_name" autocomplete="given-name" required></label>
      <label class="f">Фамилия<input name="last_name" autocomplete="family-name"></label>
      <div class="f wide geo addrf" data-geo><span>Ваш дом на карте<span class="hint"> — курьер приедет прямо к воротам</span></span>
        <div class="geo-box"><div class="geo-st" data-geo-st>${geoStTxt(null)}</div>
          <div class="geo-btns"><button type="button" class="btn sm" data-act="geomap">${ic('pin', 's')}<span data-geo-btn>Отметить на карте</span></button></div>
          <div class="geo-sug" data-geo-sug hidden></div>
          <input type="hidden" name="lat"><input type="hidden" name="lng"></div></div>
      <label class="f addrf">Район<input name="district" placeholder="Например, Центр"></label>
      <label class="f wide addrf">Адрес<input name="addr" autocomplete="street-address" placeholder="Улица, дом, квартира" required></label>
      <label class="f wide addrf">Ориентир<input name="mark" placeholder="Подъезд, этаж, рядом с…"></label>
      <p class="err wide" id="err" hidden></p>
      <button class="btn pri block wide" type="submit">Продолжить</button>
    </form>` : `<p class="warnbox">Пока новые клиенты оформляются по телефону: <a href="${esc(telHref(S.d.contact))}">${esc(S.d.contact)}</a></p>`}
    <button class="btn ghost sm" type="button" data-act="logout">Выйти</button>
  </div></div>`;
}

/* ================= основной экран ================= */
/* Меню: Главная · Питание · Тренировки · Подписка · Новости. «Купить» — вторая вкладка «Подписки», «Вес и замеры» — с главной. */
const TABS = FIT ? [['home', 'Главная', 'home'], ['food', 'Питание', 'food'], ['train', 'Тренировки', 'fit'], ['sub', 'Подписка', 'sub'], ['inbox', 'Новости', 'bell']]
  : [['sub', 'Подписка', 'sub'], ['buy', 'Купить', 'buy'], ['inbox', 'Новости', 'bell']];
const ROUTES = new Set([...TABS.map(([k]) => k), 'sub', 'buy', 'bal', 'inbox', ...(FIT ? ['body', 'rem'] : [])]);
const NAV_OF = { buy: 'sub', bal: 'sub', body: 'home', rem: 'home' }; // какой пункт меню подсвечивать
const navOf = (t) => (FIT ? NAV_OF[t] || t : t === 'bal' ? 'sub' : t);
function render() {
  const d = S.d;
  document.documentElement.classList.remove('sheet-open'); // окно пересоздаётся закрытым
  if (!ROUTES.has(S.tab)) S.tab = TABS[0][0];
  app.innerHTML = `<div class="mshell">
    <header class="mtop">
      <a href="${HOME}" class="brandlink" aria-label="Ritmo — кабинет">${wordmark}</a><span class="sp"></span>
      ${d.profiles.length > 1 ? `<label class="who"><span class="vh-t">Профиль</span><select data-act="who" aria-label="Чей профиль" data-raw>${d.profiles.map((p) => `<option value="${esc(p.id)}"${p.id === d.cid ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
      ${langSel()}
      <button class="iconbtn bell" type="button" data-tab="inbox" aria-label="Новости${d.unread ? `: ${d.unread} новых` : ''}">${ic('bell')}${d.unread ? `<span class="badge">${d.unread}</span>` : ''}</button>
      <button class="me" type="button" data-act="profile" aria-label="Профиль">${esc(initials(d.client.name))}</button>
    </header>
    <main class="mcontent" id="view">${view()}</main>
    <nav class="mnav" aria-label="Разделы">${TABS.map(([k, n, i]) => `<button type="button" data-tab="${k}"${navOf(S.tab) === k ? ' aria-current="page"' : ''}>${ic(i)}<span>${n}</span>${k === 'inbox' && d.unread ? '<b class="dot"></b>' : ''}</button>`).join('')}</nav>
    <div class="sheet-wrap" id="sheet" hidden><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-title" tabindex="-1"><div id="sh-head" hidden></div><div id="sh-body"></div></div></div>
  </div>`;
  after();
}
/** Над «Подпиской», «Купить» и «Балансом» — переключатель между ними (без трекера «Купить» — в нижнем меню). */
function subNav() {
  const it = FIT ? [['sub', 'Моя подписка'], ['buy', 'Купить'], ['bal', 'Баланс']] : [['sub', 'Моя подписка'], ['bal', 'Баланс']];
  if (!it.some(([k]) => k === S.tab)) return '';
  return `<div class="seg tnav subnav" role="tablist">${it.map(([k, n]) => `<button type="button" role="tab" class="btn sm${S.tab === k ? ' on' : ''}" aria-selected="${S.tab === k}" data-tab="${k}">${n}</button>`).join('')}</div>`;
}
function view() {
  return ({ home: () => FIT.home(), food: () => FIT.food(), train: () => FIT.train(), body: () => FIT.body(), rem: () => FIT.rem(), sub: () => subNav() + vSub(), buy: () => subNav() + vBuy(), bal: () => subNav() + vBal(), inbox: vInbox })[S.tab]();
}
function redraw() { const v = $('#view'); if (!v) return render(); v.innerHTML = view(); after(); }
let lastTab = null;
const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function after() {
  // блок «Активность» (подбор рациона, трекер): строки видов спорта и сколько ккал — public/activity.js
  if (window.RtAct) for (const ax of $$('form [data-ax]')) RtAct.bind(ax, () => { const w = ax.closest('form').elements.weight_kg; return w ? w.value : ''; });
  // полоски: при входе в раздел растут от нуля, при обновлении того же раздела — сразу на месте
  const fresh = lastTab !== S.tab && !calm(); lastTab = S.tab;
  const bars = $$('[data-w]'), w = (el) => Math.max(0, Math.min(100, +el.dataset.w || 0)) + '%';
  if (fresh) { for (const el of bars) { el.style.width = w(el); el.classList.add('grow'); } requestAnimationFrame(() => requestAnimationFrame(() => { for (const el of bars) el.classList.add('grew'); })); }
  else for (const el of bars) el.style.width = w(el);
  // новости при входе в раздел появляются по очереди; цифра на колокольчике «подпрыгивает», когда выросла
  if (fresh) for (const ul of $$('#view .nl')) ul.classList.add('stg');
  const bb = $('.bell .badge');
  if (bb && window.RtMotion && S.lastUnread != null && (S.d.unread || 0) > S.lastUnread) RtMotion.bump(bb);
  S.lastUnread = S.d.unread || 0;
  if (S.tab === 'inbox' && S.d.unread) markRead();
  if (S.tab === 'inbox' || S.tab === 'rem') pushPaint();
  if (FIT && FIT.TABS_F.has(S.tab)) FIT.after();
  // числа набегают: при входе в раздел — крупные цифры, в кольцах — когда значение изменилось
  if (window.RtFx) for (const el of $$('#view [data-count]')) if (fresh || el.dataset.from !== undefined) RtFx.count(el, nf);
  // пришли с сайта с выбранным рационом — показываем его карточку
  if (S.tab === 'buy' && S.showPlan) { S.showPlan = false; requestAnimationFrame(() => { const c = $('input[name=plan]:checked'); if (c && c.closest('label')) c.closest('label').scrollIntoView({ block: 'center' }); }); }
}
let vinT = null;
function go(tab, keepEdit) {
  S.tab = tab; lsSet('rt_tab', tab);
  if (!keepEdit) { S.fedit = false; S.fprog = false; } // анкета или опросник открыты поверх экрана — ушли в другой раздел, закрываем
  for (const b of $$('.mnav button')) { if (b.dataset.tab === navOf(tab)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  redraw(); window.scrollTo(0, 0);
  const v = $('#view'); if (v) { v.classList.remove('vin'); void v.offsetWidth; v.classList.add('vin'); clearTimeout(vinT); vinT = setTimeout(() => v.classList.remove('vin'), 450); } // плавное появление раздела: коротко, это частое действие
}

/* ---------- подписка ---------- */
const relDay = (d) => { const T = S.d.today; return d === T ? 'Сегодня' : d === addD(T, 1) ? 'Завтра' : `${WD[wd(d)]}, ${fdl(d)}`; };
const ST = { ok: 'доставлено', fail: 'не застали дома', wait: 'впереди', past: 'прошёл' };
function vSub() {
  const d = S.d, T = d.today, subs = d.subs;
  const live = subs.filter((s) => s.status === 'on' || s.status === 'soon').sort((a, b) => a.first.localeCompare(b.first));
  const cur0 = live[0];
  // смена рациона делит подписку: прежняя и продолжение показываем как одну
  const chain = []; for (let x = cur0, i = 0; x && i < 8; i++) { chain.push(x); x = x.next_id ? subs.find((y) => y.id === x.next_id) : null; }
  const cur = cur0 && chain.length > 1 ? { ...cur0, left: chain.reduce((a, x) => a + x.left, 0), last: chain[chain.length - 1].last, cal: chain.flatMap((x) => x.cal),
    ok: chain.reduce((a, x) => a + x.ok, 0), fail: chain.reduce((a, x) => a + x.fail, 0), days: chain.reduce((a, x) => a + x.days, 0),
    collect: chain.reduce((a, x) => a + (x.pay === 'courier' ? x.collect : 0), 0), price: chain.reduce((a, x) => a + (x.pay === 'debt' ? x.price : 0), 0),
    pay: chain.some((x) => x.pay === 'courier') ? 'courier' : chain.some((x) => x.pay === 'debt') ? 'debt' : cur0.pay } : cur0;
  const later = live.filter((s) => !chain.includes(s)), past = subs.filter((s) => !live.includes(s) && !chain.includes(s));
  const canChange = chain.some((x) => x.canChange);
  const head = `<div class="mhead"><h1>${FIT ? 'Подписка' : `Здравствуйте, <span data-raw>${esc(d.client.first_name)}</span>!`}</h1><p class="mute">${cur ? (cur.status === 'on' ? 'Ваша подписка идёт' : `Начинаем ${fdl(cur.first)}`) : 'Сейчас подписки нет'}</p></div>`;
  if (!cur) {
    return `${head}<section class="tile lime"><div class="lbl">Выберите рацион</div><p>Рацион, срок и первый день — оплатить можно здесь же, через Payme или Click. Привозим вечером накануне, с 19:00 до 22:00.</p>
      <button class="btn pri" type="button" data-tab="buy">${ic('buy')} Выбрать рацион</button></section>${past.length ? histCard(past) : ''}${contactCard()}`;
  }
  const total = cur.cal.length || cur.days;
  const pay = cur.pay === 'paid' ? ''
    : cur.pay === 'courier' ? `<div class="warnbox">Оплата курьеру при доставке: <b>${sum(cur.collect)}</b></div>`
      : cur.pay === 'debt' ? `<div class="warnbox">Ожидает оплаты: <b>${sum(cur.price)}</b>. Если вы уже оплатили, напишите нам — отметим.</div>` : '';
  const nx = chain.map((x) => x.next).find(Boolean); // ближайшая доставка — и после смены рациона
  // неоплаченная подписка и деньги на балансе — можно оплатить с баланса прямо здесь
  const credit = (d.balance && d.balance.credit) || 0, unpaid = [...chain, ...later].find((x) => x.pay === 'courier' || x.pay === 'debt');
  const payBal = credit > 0 && unpaid ? `<button class="btn pri block mt" type="button" data-act="paybal" data-id="${esc(unpaid.id)}">Оплатить с баланса</button><p class="hint"><span>На балансе:</span> ${sum(credit)}</p>` : '';
  return `${head}
  <section class="tile green hero">
    <div class="hrow">${daysRing(cur.left, total)}<div class="hinfo">
      <div class="lbl">${esc(cur.name)}</div>
      <div class="sub">${cur.kcal ? `~${nf(cur.kcal)} ккал · ` : ''}${esc(mealsOf(cur.plan))}</div>
      <div class="sub">${cur.status === 'on' ? `осталось доставить · последний день ${fdl(cur.last)}` : `${fdl(cur.first)} — ${fdl(cur.last)}`}</div>
    </div></div>${cur.sun ? `<div class="sub">${ic('check', 's')} Питание и в воскресенье — привозим в субботу вечером</div>` : ''}
    <div class="bar light" role="img" aria-label="Доставлено ${cur.ok} из ${total}"><i data-w="${cur.ok / total * 100}"></i></div>
    <div class="sub">Доставлено ${cur.ok} из ${dn(total)}${cur.fail ? ` · не застали дома — ${dn(cur.fail)}` : ''}</div>
    ${cur.pay === 'paid' ? `<div class="paid">${ic('check', 's')} ${cur.method === 'баланс' ? 'Оплачено с баланса' : `Оплачено${cur.method ? ' · ' + esc(cur.method) : ''}`}</div>` : ''}
    ${chain.slice(1).map((x) => `<div class="chgline">${ic('right', 's')}<span>Новый рацион — с ${esc(fdl(x.first))}:</span> <b data-raw>${esc(x.name)}</b></div>`).join('')}
    ${canChange ? `<div class="row mt"><button class="btn sm light" type="button" data-act="chg" data-id="${esc(cur0.id)}">${ic('edit', 's')} Сменить рацион</button></div>` : ''}
  </section>
  ${hintCard()}
  ${nx ? `<section class="tile lime next">
    <div class="lbl">${ic('truck')} Ближайшая доставка</div>
    <div class="big m">${esc(relDay(nx.eve))}</div>
    <div>с 19:00 до 22:00 · питание на ${esc(daysTxt(nx.days))}</div>
  </section>` : ''}
  ${pay || payBal ? `<section class="card">${pay}${payBal}</section>` : ''}
  <section class="card">
    <header><h2>Дни питания</h2><span class="mute small">${fds(cur.first)} — ${fds(cur.last)}</span></header>
    <ol class="cal">${cur.cal.map((x) => `<li class="${x.st}${x.d === T ? ' today' : ''}" title="${esc(ST[x.st])}"><b>${dd(x.d)}</b><span>${WD[wd(x.d)]}</span>${x.st === 'ok' ? ic('check', 's') : ''}</li>`).join('')}</ol>
    <div class="legend2"><span class="ok">доставлено</span><span class="wait">впереди</span>${cur.fail ? '<span class="fail">не застали</span>' : ''}</div>
  </section>
  ${later.length ? `<section class="card"><h2>Дальше</h2><ul class="list">${later.map((s) => `<li><span class="sp"><span class="t">${esc(s.name)}</span><br><span class="small mute">${fdl(s.first)} — ${fdl(s.last)}, ${dn(s.days)}</span></span>${s.pay === 'paid' ? '<span class="pill ok">оплачено</span>' : '<span class="pill warn">к оплате</span>'}</li>`).join('')}</ul></section>` : ''}
  ${FIT ? '' : weightLine()}
  <button class="btn pri block" type="button" data-act="renew" data-plan="${esc(cur.plan)}">Продлить подписку</button>
  ${past.length ? histCard(past) : ''}
  ${contactCard()}`;
}
/** Вес за месяц — в кабинете без трекера: записи с еженедельного опроса (их вносит Ritmo). */
function weightLine() {
  const ws = S.d.weights || [], sp = wSpark(ws, S.d.today), last = ws[ws.length - 1];
  if (!sp) return '';
  return `<section class="card wline"><div><span class="small mute">Вес</span><b class="wbig">${kgf(last.kg)}<small> кг</small></b><span class="wd ${sp.d < 0 ? 'down' : sp.d > 0 ? 'up' : ''}">${sp.txt}</span></div>${sp.svg}</section>`;
}
function histCard(list) {
  const t = { done: 'завершена', stopped: 'остановлена' };
  return `<section class="card"><details><summary>История подписок · ${list.length}</summary><ul class="list mt">${list.map((s) => `<li><span class="sp"><span class="t">${esc(s.name)}${s.trial ? ' · пробные' : ''}</span><br><span class="small mute">${fdl(s.first)} — ${fdl(s.last)}</span></span><span class="small mute">${esc(t[s.status] || '')} · ${s.ok}/${s.cal.length}</span></li>`).join('')}</ul></details></section>`;
}
/** Рацион под новый вес: клиент похудел или набрал, и рацион уже не по норме — совет и смена в одно нажатие
    (сервер: server/planhint.js). Та же карточка — в трекере, на главной и в «Весе». */
function hintCard() {
  const h = S.d && S.d.planHint;
  if (!h) return '';
  return `<section class="card phint"><div class="phh">${ic('weight')}<h2>Рацион под новый вес</h2></div>
    ${h.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
    <div class="row mt"><button class="btn pri sm" type="button" data-act="chg" data-id="${esc(h.sub_id)}" data-plan="${esc(h.rec)}">Сменить на «${esc(h.rec_name)}»</button><button class="btn sm ghost" type="button" data-act="hint-skip" data-id="${esc(h.sub_id)}" data-k="${esc(h.rec)}">Не сейчас</button></div></section>`;
}
function contactCard() {
  const p = S.d.contact; if (!p) return '';
  return `<section class="card contact"><div><b>Вопрос, пауза или замена блюда?</b><p class="small mute">Напишите или позвоните — поможем.</p></div>
    <div class="row"><a class="btn sm" href="${esc(telHref(p))}">${ic('phone', 's')} Позвонить</a><a class="btn sm" href="${esc(tgHref(p))}" target="_blank" rel="noopener">${ic('send', 's')} Telegram</a></div></section>`;
}

/* ---------- покупка ---------- */
function buyState() {
  const sh = S.d.shop;
  const has = (k) => k && sh.plans.some((p) => p.k === k);
  if (!S.buy) S.buy = { plan: [sh.rec && sh.rec.k, sh.currentPlan, 'bal'].find(has) || (sh.plans[0] || {}).k, term: '12', start: sh.start, sun: !!sh.sun };
  // рацион, выбранный на сайте: анкету подбора не навязываем — её можно открыть кнопкой «Подобрать»
  if (wantPlan) { if (has(wantPlan)) { S.buy.plan = wantPlan; S.showPlan = true; if (!sh.rec && !S.adv) S.adv = 'skip'; } wantPlan = null; }
  const B = S.buy;
  if (!sh.terms.some((t) => t.k === B.term)) B.term = '12';
  if (!sh.starts.some((s) => s.d === B.start)) B.start = sh.start;
  return B;
}
/** Первые дни на выбор: без воскресений — воскресенье первым днём не предлагаем. */
function startOpts(B) {
  const list = S.d.shop.starts.filter((x) => B.sun || wd(x.d) !== 0);
  if (!list.some((x) => x.d === B.start) && list.length) B.start = (list.find((x) => x.d > B.start) || list[0]).d;
  return list.map((x) => `<option value="${x.d}"${x.d === B.start ? ' selected' : ''}>${esc(`${WD[wd(x.d)]}, ${fdl(x.d)}`)}</option>`).join('');
}
const eveTxt = (E) => { const T = S.d.today; return E === T ? 'сегодня вечером' : E === addD(T, 1) ? 'завтра вечером' : `${WD[wd(E)]}, ${fdl(E)}, вечером`; };
/** Под выбором первого дня: когда привезём и до какого часа можно заказать на завтра. */
function eveHint(B) {
  const sh = S.d.shop, st = sh.starts.find((x) => x.d === B.start);
  return `${st ? `Привезём ${eveTxt(st.eve)}, с 19:00 до 22:00 — питание приезжает накануне. ` : ''}Заказ до ${sh.cutoff}:00 — можно начать уже завтра.`;
}
function vBuy() {
  const sh = S.d.shop;
  if (!sh.plans.length) return '<div class="mhead"><h1>Купить подписку</h1></div><div class="empty">Цены пока не заданы — позвоните нам.</div>' + contactCard();
  const B = buyState();
  const full = sh.plans; // только рационы на весь день: Duo и Morning сняты с продажи в 1.57.0
  const per24 = (p) => Math.round((p.price['24'] || p.day * 24) / 24 / 100) * 100;
  const pcard = (p) => `<label class="pcard"><input type="radio" name="plan" value="${esc(p.k)}" class="vh"${p.k === B.plan ? ' checked' : ''}>
    <span class="pt"><b>${esc(p.name)}</b>${p.kcal ? `<span class="kc">~${nf(p.kcal)} ккал</span>` : ''}${sh.rec && sh.rec.k === p.k ? '<span class="recb">вам подходит</span>' : !sh.rec && p.k === sh.popular ? '<span class="recb pop">чаще выбирают</span>' : ''}</span>
    <span class="small mute">${esc(p.meals >= 4 ? `${PLAN_D[p.k] || ''} · ${mealsOf(p.k)}` : PLAN_D[p.k] || mealsOf(p.k))}</span>
    <span class="small">от <b>${sum(per24(p))}</b> в день</span></label>`;
  return `<div class="mhead"><h1>Купить подписку</h1><p class="mute">Выберите рацион, срок и первый день. Подписка сразу встанет в график доставки.</p></div>
  ${advice()}
  <form class="stack" data-form="buy" novalidate>
    <section class="card"><h2>1. Рацион на весь день</h2><div class="plans">${full.map(pcard).join('')}</div></section>
    <section class="card"><h2>2. Сколько дней</h2><div class="seg terms" id="terms">${terms(B)}</div>
      <p class="hint">Чем дольше, тем выгоднее.</p>
      ${sh.sun !== undefined ? `<h3>Питание и в воскресенье?</h3>${seg('sun', [['0', 'Без воскресений', 'с понедельника по субботу'], ['1', 'С воскресеньями', 'каждый день']], B.sun ? '1' : '0', 'sunseg')}
      <p class="hint">Еду на воскресенье привезём в субботу вечером вместе с понедельником. Цена дня та же: с воскресеньями подписка просто идёт без перерыва.</p>` : ''}</section>
    ${S.d.client.addr ? '' : `<section class="card"><h2>Куда привозить</h2><div class="form">
      <div class="f wide geo" data-geo><span>Ваш дом на карте<span class="hint"> — курьер приедет прямо к воротам</span></span>
        <div class="geo-box"><div class="geo-st" data-geo-st>${geoStTxt(null)}</div>
          <div class="geo-btns"><button type="button" class="btn sm" data-act="geomap">${ic('pin', 's')}<span data-geo-btn>Отметить на карте</span></button></div>
          <div class="geo-sug" data-geo-sug hidden></div>
          <input type="hidden" name="lat"><input type="hidden" name="lng"></div></div>
      <label class="f">Район<input name="district" placeholder="Например, Центр"></label>
      <label class="f wide">Адрес<input name="addr" autocomplete="street-address" placeholder="Улица, дом, квартира"></label>
      <label class="f wide">Ориентир<input name="mark" placeholder="Подъезд, этаж, рядом с…"></label></div></section>`}
    <section class="card"><h2>3. Первый день питания</h2>
      <label class="f"><span class="vh-t">Первый день</span><select name="start">${startOpts(B)}</select></label>
      <p class="hint" id="eve-hint">${esc(eveHint(B))}</p></section>
    <section class="tile deep total" id="buy-sum">${buySum(B)}</section>
    <section class="card"><h2>4. Оплата</h2><div id="buy-pay">${payBtns(B)}</div></section>
  </form>${contactCard()}`;
}
/* ---------- подбор рациона: анкета и рекомендация ---------- */
const GOAL_O = [['lose', 'Похудеть'], ['keep', 'Держать вес'], ['gain', 'Набрать массу']];
const MEALS_O = [['full', 'Весь день', '4–5 приёмов']]; // «Обед и ужин» и «Завтрак и перекус» убраны (1.37.0): подбираем рацион только на весь день
// 2.6.0: активность — «работа и быт» и виды спорта, общий блок public/activity.js (RtAct)
const seg = (name, opts, cur, cls = '') => `<div class="seg ${cls}" role="radiogroup">${opts.map(([v, n, h]) => `<label class="btn${v === cur ? ' on' : ''}"><input type="radio" class="vh" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span>${n}</span>${h ? `<span class="hint">${h}</span>` : ''}</label>`).join('')}</div>`;
/** Вверху «Купить»: анкета (если ещё не заполнена или клиент меняет ответы) или рекомендация с кнопкой «Выбрать». */
function advice() {
  const r = S.d.shop.rec, c = S.d.client, B = S.buy || {};
  if (r && S.adv !== 'edit') {
    const picked = B.plan === r.k;
    return `<section class="tile lime rec">
      <div class="lbl">${ic('check')} Вам подходит</div>
      <div class="big m">${esc(r.name)}</div>
      <div><b>~${nf(r.kcal)} ккал</b>${r.precise ? ` · ваша норма ~${nf(r.target)} ккал` : ''}</div>
      <p class="small">${esc(r.why)}</p>${(r.how || []).map((l) => `<p class="small mute">${esc(l)}</p>`).join('')}${(r.warn || []).map((w) => `<p class="small"><b>${esc(w)}</b></p>`).join('')}
      <div class="row">${picked ? `<span class="pill ok">${ic('check', 's')} выбран ниже</span>` : `<button class="btn pri" type="button" data-act="rec-pick" data-k="${esc(r.k)}">Выбрать «${esc(r.name)}»</button>`}<button class="btn ghost sm" type="button" data-act="adv-edit">Изменить ответы</button></div>
    </section>`;
  }
  if (!r && S.adv === 'skip') return `<section class="card row"><span class="sp"><b>Не знаете, какой рацион взять?</b><br><span class="small mute">Ответьте на пару вопросов — подскажем.</span></span><button class="btn sm" type="button" data-act="adv-edit">Подобрать</button></section>`;
  const w = c.weight_kg ? kgf(c.weight_kg) : '';
  return `<section class="card adv"><h2>Подберём рацион под вас</h2>
    <p class="small mute">Ответьте на несколько вопросов — посчитаем норму калорий и подскажем, какой рацион подходит.</p>
    <form class="form" data-form="prefs" novalidate>
      <div class="f wide">Ваша цель${seg('goal', GOAL_O, c.goal || '')}</div>
      <div class="f wide">Что привозить${seg('meals', MEALS_O, 'full', 'wraps')}</div>
      <div class="f wide">Пол${seg('sex', [['f', 'Женщина'], ['m', 'Мужчина']], c.sex || '')}</div>
      <label class="f">Возраст, лет<input name="age" inputmode="numeric" maxlength="3" value="${esc(c.age || '')}"></label>
      <label class="f">Рост, см<input name="height_cm" inputmode="numeric" maxlength="3" value="${esc(c.height_cm || '')}"></label>
      <label class="f">Вес, кг<input name="weight_kg" inputmode="decimal" maxlength="5" value="${esc(w)}"></label>
      <div class="wide">${RtAct.html({ life: c.life || '', sports: c.sports || [] })}</div>
      <p class="hint wide">Пол, возраст, рост и вес можно не указывать — тогда подскажем по цели. Расчёт ориентировочный (формула Миффлина — Сан Жеора) и не заменяет совет врача.</p>
      <p class="err wide" id="err" hidden></p>
      <div class="wide row"><button class="btn pri" type="submit">Подобрать рацион</button>${r ? '<button class="btn ghost" type="button" data-act="adv-cancel">Отмена</button>' : ''}<span class="sp"></span>${r ? '' : '<button class="btn ghost sm" type="button" data-act="adv-skip">Выберу сам</button>'}</div>
    </form></section>`;
}
function terms(B) {
  const p = S.d.shop.plans.find((x) => x.k === B.plan) || S.d.shop.plans[0];
  return S.d.shop.terms.map((t) => `<label class="btn${t.k === B.term ? ' on' : ''}"><input type="radio" name="term" value="${t.k}" class="vh"${t.k === B.term ? ' checked' : ''}>
    <span>${t.trial ? 'Пробные 2 дня' : dn(t.days)}</span><span class="hint">${sum(p.price[t.k])}${t.pct ? ` · −${String(t.pct).replace('.', ',')}%` : ''}</span></label>`).join('');
}
function buySum(B) {
  const sh = S.d.shop, p = sh.plans.find((x) => x.k === B.plan), t = sh.terms.find((x) => x.k === B.term), st = sh.starts.find((x) => x.d === B.start);
  if (!p || !t) return '';
  const total = p.price[t.k], cr = Math.max(0, Math.min(sh.credit || 0, total));
  return `<div class="lbl">Итого</div><div class="big m">${nf(total)}<small> сум</small></div>
    <div class="sub">«${esc(p.name)}» · ${t.trial ? 'пробные 2 дня' : dn(t.days)} · ≈${sum(Math.round(total / t.days / 100) * 100)} в день</div>
    ${cr ? `<div class="sub balline"><span>С баланса:</span> <b>−${sum(cr)}</b><br><span>К оплате:</span> <b>${sum(total - cr)}</b></div>` : ''}
    ${st ? `<div class="sub">Первый день — ${esc(fdl(st.d))}, первая доставка — ${esc(st.eve === S.d.today ? 'сегодня' : fdl(st.eve))} с 19:00 до 22:00</div>` : ''}
    <div class="sub">${B.sun ? 'Каждый день, и в воскресенье' : 'С понедельника по субботу'}</div>`;
}
/** Хватает ли баланса на подписку целиком / в минусе ли он. */
function buyBal(B) {
  const sh = S.d.shop, p = sh.plans.find((x) => x.k === B.plan), t = sh.terms.find((x) => x.k === B.term), cr = sh.credit || 0;
  const total = p && t ? p.price[t.k] : 0;
  return { cr, total, full: cr > 0 && total > 0 && cr >= total, neg: cr < 0 };
}
function payBtns(B) {
  const pr = S.d.shop.providers, bb = buyBal(B || buyState());
  if (bb.neg) return `<p class="warnbox"><span>На балансе:</span> <b>${sum(bb.cr)}</b><br><span>Сначала пополните баланс — потом можно оформить подписку.</span></p><button class="btn pri block" type="button" data-tab="bal">Пополнить баланс</button>`;
  if (bb.full) return `<div class="paybtns"><button class="btn pri block" type="submit">Оформить — оплатить с баланса</button></div><p class="hint"><span>С баланса спишем:</span> ${sum(bb.total)}<br><span>Останется на балансе:</span> ${sum(bb.cr - bb.total)}</p>`;
  if (!pr.length) return `<p class="warnbox">Онлайн-оплата скоро появится. Чтобы оформить подписку сейчас, позвоните или напишите нам: <a href="${esc(telHref(S.d.contact))}">${esc(S.d.contact)}</a></p>`;
  return `<div class="paybtns">${pr.map((p) => `<button class="btn ${p.online ? 'pri' : ''} block pay-${esc(p.id)}" type="submit" name="provider" value="${esc(p.id)}">${p.online ? `Оплатить через ${esc(p.name)}` : 'Оформить, оплачу курьеру наличными'}${p.test ? ' (тест)' : ''}</button>`).join('')}</div>
    <p class="hint">${pr.some((p) => p.online) ? 'Откроется страница платёжной системы. После оплаты вернётесь сюда — подписка появится сразу.' : ''}</p>`;
}

/* ---------- баланс ---------- */
/** Подтверждение: оплатить неоплаченную подписку с баланса. */
function payBalSheet(id) {
  const x = S.d.subs.find((y) => y.id === id); if (!x) return;
  const due = x.pay === 'courier' ? x.collect : x.price, cr = (S.d.balance && S.d.balance.credit) || 0, take = Math.min(cr, due);
  sheet(`<div class="sh"><div><h2 id="sh-title">Оплатить с баланса</h2><div class="sub" data-raw>${esc(x.name)}</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
    <p class="mt"><span>К оплате:</span> <b>${sum(due)}</b><br><span>На балансе:</span> ${sum(cr)}</p>
    <p><span>Спишем с баланса:</span> <b>${sum(take)}</b>${due > take ? `<br><span>Останется оплатить:</span> ${sum(due - take)}` : ''}</p>
    <button class="btn pri block mt" type="button" data-act="paybal-ok" data-id="${esc(id)}">Оплатить ${esc(sum(take))}</button>`);
}
const OPK = { topup: 'Пополнение', change: 'Смена рациона', buy: 'Оплата подписки', owner: 'Изменение от Ritmo' };
const amtOf = (v) => +String(v || '').replace(/\D/g, '') || 0;
function vBal() {
  const b = S.d.balance || { credit: 0, ops: [], providers: [] }, cr = b.credit || 0;
  const pr = b.providers || [];
  return `<div class="mhead"><h1>Баланс</h1><p class="mute">Деньги с баланса зачитываются при покупке подписки и смене рациона.</p></div>
  <section class="tile ${cr < 0 ? 'red' : 'green'} hero bal">
    <div class="lbl">На балансе</div>
    <div class="big"><span data-count="${cr}">${nf(cr)}</span><small> сум</small></div>
    <div class="sub">${cr < 0 ? 'Баланс в минусе — пополните его, потом можно купить подписку.' : cr > 0 ? 'Зачтём сами при следующей подписке или смене рациона.' : 'Пополнить можно в любое время.'}</div>
  </section>
  <section class="card"><h2>Пополнить</h2>${pr.length ? `<form class="stack" data-form="topup" novalidate>
      <label class="f">Сумма, сум<input name="amount" inputmode="numeric" autocomplete="off" placeholder="100 000" value="${cr < 0 ? esc(nf(-cr)) : ''}"></label>
      <div class="chips">${[50000, 100000, 200000, 500000].map((v) => `<button class="btn sm" type="button" data-act="topamt" data-v="${v}">${nf(v)}</button>`).join('')}</div>
      <p class="err" id="err" hidden></p>
      <div class="paybtns">${pr.map((p) => `<button class="btn pri block pay-${esc(p.id)}" type="submit" name="provider" value="${esc(p.id)}">Пополнить через ${esc(p.name)}${p.test ? ' (тест)' : ''}</button>`).join('')}</div>
      <p class="hint">Откроется страница платёжной системы. После оплаты вернётесь сюда — деньги сразу появятся на балансе.</p></form>`
    : `<p class="warnbox">Онлайн-пополнение скоро появится. Пока напишите или позвоните нам — поможем.</p>`}</section>
  <section class="card"><h2>История</h2>${b.ops.length ? `<ul class="list balops">${b.ops.map((o) => `<li><span class="sp"><span class="t">${esc(OPK[o.kind] || 'Изменение')}</span>${o.kind === 'owner' && o.note ? `<br><span class="small mute" data-raw>${esc(o.note)}</span>` : ''}<br><span class="small mute">${esc(when(o.created_at))}</span></span><b class="nw ${o.amount < 0 ? 'neg' : 'pos'}">${o.amount > 0 ? '+' : ''}${sum(o.amount)}</b></li>`).join('')}</ul>` : '<p class="mute">Пока движений не было.</p>'}</section>
  ${contactCard()}`;
}

/* ---------- смена рациона по ходу подписки ---------- */
async function changeSheet(id, pre) {
  sheet(`<div class="sh"><div><h2 id="sh-title">Сменить рацион</h2></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div><p class="mt mute">Считаем…</p>`);
  let o;
  try { o = await api('GET', `/api/my/change?sub_id=${encodeURIComponent(id)}${S.d.cid ? '&cid=' + encodeURIComponent(S.d.cid) : ''}`); } catch (e) { return toast(e.message); }
  if (!o.ok) {
    return sheet(`<div class="sh"><div><h2 id="sh-title">Сменить рацион</h2></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
      <p class="mt">${o.reason === 'trial' ? 'Пробные дни поменять нельзя — после них выберите рацион в разделе Купить.' : o.reason === 'partial' ? 'Сначала дождёмся доплаты за прошлую смену рациона — потом можно сменить ещё раз.' : 'Ближайшие дни уже готовятся, а других впереди нет. Напишите нам — поможем.'}</p>${contactCard()}`);
  }
  S.chg = { o, plan: pre && o.list.some((p) => p.k === pre) ? pre : null, id }; // из совета «рацион под новый вес» — сразу выбран
  chgPaint();
}
/** Сколько стоит смена — словами. */
function chgMoney(o, x) {
  if (o.pay === 'paid') return x.diff > 0 ? [`доплата ${sum(x.diff)}`, 'up'] : x.diff < 0 ? [`${sum(-x.diff)} на баланс`, 'down'] : ['без доплаты', ''];
  if (o.pay === 'free') return ['', ''];
  return [sum(x.newRem), x.newRem > o.oldRem ? 'up' : x.newRem < o.oldRem ? 'down' : ''];
}
function chgPaint() {
  const { o, plan } = S.chg, x = o.list.find((p) => p.k === plan);
  const when = o.eve === S.d.today ? 'сегодня' : o.eve === addD(S.d.today, 1) ? 'завтра' : fdl(o.eve);
  const card = (p) => { const [m, cls] = chgMoney(o, p); return `<label class="btn chgp${p.k === plan ? ' on' : ''}"><input type="radio" class="vh" name="plan" value="${esc(p.k)}"${p.k === plan ? ' checked' : ''}>
    <span class="sp"><b>${esc(p.name)}</b><span class="small mute">${p.kcal ? `~${nf(p.kcal)} ккал · ` : ''}${esc(mealsOf(p.k))}</span></span>${m ? `<span class="chgm ${cls}">${esc(m)}</span>` : ''}</label>`; };
  let foot = '';
  if (x) {
    // оплаченная подписка: дороже — доплата с баланса; не хватает — пополнить онлайн на разницу, после оплаты рацион сменится сам
    const cr = o.credit || 0, need = o.pay === 'paid' && x.diff > 0 ? Math.max(0, x.diff - cr) : 0;
    const balTxt = `<br><span class="small mute"><span>На балансе:</span> ${esc(sum(cr))}</span>`;
    const line = o.pay === 'paid' ? (x.diff > 0 ? (need ? `<span>Доплата:</span> <b>${sum(x.diff)}</b>${balTxt}<br><span>Не хватает:</span> <b>${sum(need)}</b> <span class="small mute">— пополните баланс, и рацион сменится сам.</span>`
      : `<span>Доплата с баланса:</span> <b>${sum(x.diff)}</b><br><span class="small mute"><span>Останется на балансе:</span> ${esc(sum(cr - x.diff))}</span>`)
      : x.diff < 0 ? `<span>На баланс:</span> <b>${sum(-x.diff)}</b><br><span class="small mute">Зачтём при следующей подписке.</span>` : 'Без доплаты.')
      : o.pay === 'courier' || o.pay === 'debt' ? `<span>${o.pay === 'courier' ? 'К оплате курьеру за оставшиеся дни:' : 'К оплате за оставшиеся дни:'}</span> <b>${sum(x.newRem)}</b><br><span class="small mute">Было ${sum(o.oldRem)}</span>` : '';
    const payBtns = need
      ? (o.providers.length ? `<div class="paybtns">${o.providers.map((p) => `<button class="btn pri block" type="submit" name="provider" value="${esc(p.id)}">Пополнить на ${esc(sum(need))} через ${esc(p.name)}</button>`).join('')}</div>`
        : `<p class="warnbox">Онлайн-оплата пока недоступна. Напишите нам — поможем сменить рацион.</p>`)
      : `<button class="btn pri block" type="submit">Сменить на ${esc(x.name)}</button>`;
    foot = `<div class="chgsum">${line}</div><p class="err" hidden></p>${payBtns}`;
  }
  sheet(`<div class="sh"><div><h2 id="sh-title">Сменить рацион</h2><div class="sub"><span>Сейчас:</span> <span data-raw>${esc(o.name)}</span></div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
    <div class="chgwhen">${ic('truck', 's')}<div><b>Новый рацион — с ${esc(fdl(o.from))}</b><br><span>Первая доставка — <span>${esc(when)}</span> с 19:00 до 22:00.</span><br><span class="small">Дни, которые уже готовятся, останутся прежними.</span></div></div>
    <form class="stack mt" data-form="chg" novalidate><div class="chgl">${o.list.map(card).join('')}</div>${foot || '<p class="hint">Выберите рацион — покажем, сколько это стоит.</p>'}</form>`);
}

/* ---------- новости и push ---------- */
function vInbox() {
  const ns = S.d.notices;
  return `<div class="mhead"><h1>Новости</h1><p class="mute">Доставка, оплата, окончание подписки.</p></div>
  ${(() => { const h = notifCard(); return `<section class="card ncard" id="push" data-push data-h="${hsh(h)}">${h}</section>`; })()}
  ${ns.length ? `<section class="card"><ul class="list nl">${ns.map((n) => `<li class="${n.read ? '' : 'new'}"><div class="nh"><span class="t">${esc(n.title)}</span><span class="small mute">${esc(when(n.created_at))}</span></div>${n.body ? `<p class="small">${esc(n.body)}</p>` : ''}</li>`).join('')}</ul></section>`
    : '<div class="empty">Пока новостей нет. Здесь появятся сообщения о доставке и оплате.</div>'}`;
}
const when = (iso) => {
  const t = Date.parse(iso), loc = new Date(t + 5 * 3600000).toISOString(), d = loc.slice(0, 10), hm = loc.slice(11, 16);
  return d === S.d.today ? `сегодня, ${hm}` : d === addD(S.d.today, -1) ? `вчера, ${hm}` : `${fds(d)}, ${hm}`;
};
const pushOK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let pushSub = null, pushBusy = false, pushMsg = '', pushSynced = false, swReg = null;
/** Переключатель «вкл/выкл». */
const sw = (on, act, label, busy) => `<button class="switch${busy ? ' busy' : ''}" type="button" role="switch" aria-checked="${!!on}" aria-label="${label}" data-act="${act}"${busy ? ' aria-busy="true"' : ''}><i></i></button>`;
/** Уведомления — управление только здесь, в «Новостях»: этот телефон и автонапоминания трекера. */
function notifCard() {
  const c = S.d.client;
  let phone;
  if (!pushOK && isIOS && !standalone()) {
    phone = `<div class="prow top"><span class="pic">${ic('bell')}</span><span class="sp"><b>На этот телефон</b>
      <span class="small mute">На iPhone уведомления работают, когда кабинет добавлен на экран «Домой»:</span>
      <ol class="small steps"><li>Нажмите «Поделиться» внизу Safari.</li><li>Выберите «На экран „Домой“».</li><li>Откройте Ritmo с экрана «Домой» и включите уведомления здесь.</li></ol></span></div>`;
  } else if (!pushOK) {
    phone = `<div class="prow"><span class="pic">${ic('bell')}</span><span class="sp"><b>На этот телефон</b><span class="small mute">Этот браузер не поддерживает уведомления. Новости всё равно будут здесь и в SMS.</span></span></div>`;
  } else if (Notification.permission === 'denied') {
    phone = `<div class="prow"><span class="pic">${ic('bell')}</span><span class="sp"><b>На этот телефон</b><span class="small mute">Уведомления запрещены в настройках браузера. Разрешите их для ritmo-app.uz и обновите страницу.</span></span></div>`;
  } else {
    phone = `<div class="prow"><span class="pic">${ic('bell')}</span><span class="sp"><b>На этот телефон</b><span class="small mute">${pushBusy ? 'Включаем…' : 'Доставка, оплата, окончание подписки и ваши напоминания'}</span></span>${sw(pushSub || pushBusy, pushSub ? 'push-off' : 'push-on', 'Уведомления на этот телефон', pushBusy)}</div>`;
  }
  const auto = FIT && c.fit_at ? `<div class="prow"><span class="pic">${ic('fit')}</span><span class="sp"><b>Автонапоминания трекера</b><span class="small mute">В обед — план дня, вечером — добран ли белок, в воскресенье — итоги недели.</span></span>${sw(c.fit_remind, 'fremind', 'Автонапоминания трекера')}</div>` : '';
  const test = pushOK && pushSub && !pushBusy ? `<button class="btn ghost sm ntest" type="button" data-act="push-test">${ic('send', 's')} Отправить проверочное уведомление</button>` : '';
  return `<h2>Уведомления</h2><div class="plist">${phone}${auto}</div>${test}${pushMsg ? `<p class="small pmsg">${pushMsg}</p>` : ''}`;
}
/** Фоновый обработчик (нужен для push). Ждём не дольше 8 секунд: если он не запустился, говорим об этом, а не молчим. */
function swReady() {
  if (swReg) return Promise.resolve(swReg);
  const wait = new Promise((ok, no) => setTimeout(() => no(new Error('Не запустился фоновый обработчик уведомлений. Закройте кабинет полностью и откройте снова.')), 8000));
  return Promise.race([navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready), wait]).then((r) => (swReg = r));
}
let pushT = null;
/** Короткий отпечаток разметки: перерисовываем карточку, только если она правда изменилась. */
const hsh = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = (h * 33 + str.charCodeAt(i)) | 0; return String(h >>> 0); };
async function pushPaint(force) {
  if (pushOK && !pushBusy) {
    try { const reg = await swReady(); pushSub = await reg.pushManager.getSubscription(); } catch (_) { pushSub = null; }
    if (pushSub && Notification.permission !== 'granted') pushSub = null; // запретили в настройках телефона
    // подписка есть в телефоне — напоминаем серверу о ней (раз за запуск): вдруг он её потерял
    if (pushSub && !pushSynced) { pushSynced = true; api('POST', '/api/my/push', { sub: pushSub.toJSON(), ua: navigator.userAgent.slice(0, 160) }).catch(() => { pushSynced = false; }); }
  }
  // палец на экране — не меняем кнопки под ним (иначе нажатие теряется), перерисуем чуть позже
  if (!force && tapBusy()) { clearTimeout(pushT); pushT = setTimeout(pushPaint, 500); return; }
  const html = notifCard(), h = hsh(html);
  for (const el of $$('[data-push]')) if (el.dataset.h !== h) { el.innerHTML = html; el.dataset.h = h; }
  for (const el of $$('[data-pushhint]')) el.innerHTML = pushSub ? '' : `<section class="card row"><span class="sp small">Чтобы напоминания приходили на телефон, включите уведомления в разделе Новости.</span><button class="btn sm" type="button" data-tab="inbox">Открыть</button></section>`;
}
const keyBytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
const sameKey = (sub, key) => { try { const k = new Uint8Array(sub.options.applicationServerKey); return k.length === key.length && k.every((v, i) => v === key[i]); } catch (_) { return true; } };
/** Включить: разрешение спрашиваем сразу в обработчике нажатия (iPhone иначе может не показать запрос), переключатель сразу «вкл» с «Включаем…». */
async function pushOn() {
  if (pushBusy) return;
  const perm0 = Notification.permission;
  const permP = perm0 === 'default' ? Notification.requestPermission() : Promise.resolve(perm0);
  pushBusy = true; pushMsg = ''; pushPaint(true);
  try {
    const perm = await permP;
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Уведомления запрещены. Разрешите их: Настройки телефона → Уведомления → Ritmo.' : 'Уведомления не разрешены — в запросе нажмите Разрешить.');
    const reg = await swReady(), key = keyBytes(S.d.push.key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api('POST', '/api/my/push', { sub: sub.toJSON(), ua: navigator.userAgent.slice(0, 160) });
    pushSub = sub; pushSynced = true;
    pushMsg = 'Готово! Проверьте кнопкой выше — уведомление придёт через несколько секунд.';
    toast('Уведомления включены'); if (window.RtSound) RtSound.play('take');
  } catch (e) {
    pushMsg = esc(e && e.name === 'NotAllowedError' ? 'Уведомления запрещены. Разрешите их: Настройки телефона → Уведомления → Ritmo.' : (e && e.message) || 'Не получилось включить уведомления');
    toast('Не получилось включить уведомления');
  } finally { pushBusy = false; pushPaint(true); }
}
async function pushOff() {
  if (pushBusy) return;
  pushBusy = true; pushMsg = '';
  try {
    const reg = await swReady(), sub = await reg.pushManager.getSubscription();
    if (sub) { await api('POST', '/api/my/push/off', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    pushSub = null; toast('Уведомления выключены');
  } catch (e) { toast((e && e.message) || 'Не получилось'); } finally { pushBusy = false; pushPaint(true); }
}
/** Проверка: шлём на этот телефон и честно говорим, что ответил сервис уведомлений. */
async function pushTest() {
  pushMsg = 'Отправляем…'; pushPaint(true);
  let r;
  try { r = await api('POST', '/api/my/push/test', { sub: pushSub ? pushSub.toJSON() : undefined }); } catch (e) { pushMsg = esc(e.message); return pushPaint(true); }
  if (r.sent) { pushMsg = 'Отправили — уведомление придёт через несколько секунд. Если его нет: Настройки телефона → Уведомления → Ritmo — разрешите уведомления и проверьте, что выключен режим Не беспокоить.'; toast('Отправили'); }
  else if (r.status === 404 || r.status === 410 || r.status === 400 || !r.total) {
    // подписка этого телефона больше не действует — снимаем её, чтобы включить заново
    try { if (pushSub) await pushSub.unsubscribe(); } catch (_) { /* уже нет */ }
    pushSub = null; pushMsg = 'Подписка этого телефона устарела. Включите уведомления ещё раз.';
  } else pushMsg = `<span>Сервис уведомлений не принял сообщение. Выключите и включите уведомления ещё раз; не поможет — напишите нам.</span>${r.reason || r.status ? `<br><span class="mute" data-raw>${esc(r.reason || 'HTTP ' + r.status)}</span>` : ''}`;
  pushPaint(true);
}
let reading = false;
async function markRead() {
  if (reading) return; reading = true;
  try { await api('POST', '/api/my/notices/read', { cid: S.d.cid }); S.d.unread = 0; const b = $('.bell .badge'); if (b) b.remove(); const dot = $('.mnav .dot'); if (dot) dot.remove(); } catch (_) { /* не страшно */ }
  reading = false;
}

/* ---------- окна ---------- */
/** Окно снизу. Новое окно открывается с начала; перерисовка открытого (выбор в списке) оставляет прокрутку на месте.
    Пока окно открыто, страница под ним не прокручивается (на iPhone жест иначе уходит странице). */
function sheet(html) {
  const w = $('#sheet'), b = $('#sh-body'), hd = $('#sh-head'), fresh = window.RtMotion ? !RtMotion.isOpen(w) : w.hidden;
  b.innerHTML = html;
  // заголовок с крестиком — над прокруткой: всегда на месте, и нажатие на крестик не уходит на остановку прокрутки
  const top = b.firstElementChild, head = !!(hd && top && top.matches('.sh, .phead') && top.querySelector('[data-act=close]'));
  if (hd) { if (head) hd.replaceChildren(top); else hd.replaceChildren(); hd.hidden = !head; $('.sheet', w).classList.toggle('has-head', head); }
  if (window.RtMotion) RtMotion.show(w); else w.hidden = false;
  document.documentElement.classList.add('sheet-open');
  // фокус — на само окно (для клавиатуры и экранного диктора), без рамки на кнопке: на телефоне она выглядела как «наведение»
  if (fresh) { b.scrollTop = 0; if (hd) hd.classList.remove('sc'); $('.sheet', w).focus({ preventScroll: true }); }
}
function closeSheet() {
  const w = $('#sheet'), hd = $('#sh-head');
  // заголовок убираем, когда окно уже скрылось: иначе на уходе оно «прыгает»
  const clear = () => { if (hd) { hd.replaceChildren(); hd.hidden = true; } };
  if (w && window.RtMotion) RtMotion.hide(w, clear); else { if (w) w.hidden = true; clear(); }
  document.documentElement.classList.remove('sheet-open');
}
if (window.RtTap) RtTap.slow.add('push-on'); // разрешение на уведомления iPhone даёт только по «настоящему» нажатию
/* анимация человечка в окне упражнения на время прокрутки замирает — iPhone не дёргает прокрутку перерисовкой */
let figT = null;
const figs = (on) => { for (const s of $$('#sh-body svg.xfig')) { try { if (on) s.unpauseAnimations(); else s.pauseAnimations(); } catch (_) { /* нет SMIL */ } } };
document.addEventListener('touchstart', (e) => { if (e.target.closest && e.target.closest('#sh-body')) { clearTimeout(figT); figs(false); } }, { passive: true });
document.addEventListener('scroll', (e) => { if (e.target && e.target.id === 'sh-body') { const hd = $('#sh-head'); if (hd) hd.classList.toggle('sc', e.target.scrollTop > 4); }
  if (e.target && e.target.id === 'sh-body') { clearTimeout(figT); figs(false); figT = setTimeout(() => { if (!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) figs(true); }, 500); } }, { passive: true, capture: true });
document.addEventListener('touchend', () => { clearTimeout(figT); figT = setTimeout(() => { if (!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) figs(true); }, 700); }, { passive: true });
function profileSheet() {
  const c = S.d.client, addr = [c.district, c.addr].filter(Boolean).join(', '), snd = window.RtSound ? RtSound.on : null, cr = (S.d.balance && S.d.balance.credit) || 0;
  const go1 = (tag, attrs, icon, title, sub, raw) => `<${tag} class="prow" ${attrs}><span class="pic">${ic(icon)}</span><span class="sp"><b>${title}</b>${sub ? `<span class="small mute"${raw ? ' data-raw' : ''}>${sub}</span>` : ''}</span>${ic('right', 's')}</${tag}>`;
  sheet(`<div class="phead"><span class="pava" data-raw>${esc(initials(c.name))}</span><div class="sp"><h2 id="sh-title" data-raw>${esc(c.name)}</h2><div class="sub">${esc(S.d.phone)}</div></div>
      <button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
    ${addr || c.mark || c.excl ? `<div class="plist">
      ${addr || c.mark ? `<div class="prow top"><span class="pic">${ic('pin')}</span><span class="sp"><span class="small mute">Адрес доставки</span><b data-raw>${esc(addr || '—')}</b>${c.mark ? `<span class="small mute">Ориентир: <span data-raw>${esc(c.mark)}</span></span>` : ''}</span></div>` : ''}
      ${c.excl ? `<div class="prow top"><span class="pic">${ic('food')}</span><span class="sp"><span class="small mute">Не едите</span><b data-raw>${esc(c.excl)}</b></span></div>` : ''}
      <p class="pnote">Чтобы изменить адрес или исключить продукты, напишите нам — поменяем.</p></div>` : ''}
    <div class="plist">
      ${go1('button', 'type="button" data-tab="bal"', 'wallet', 'Баланс', `<span>На балансе:</span> <span class="nw${cr < 0 ? ' neg' : ''}">${sum(cr)}</span>`)}
      ${FIT ? go1('button', 'type="button" data-act="f-edit-profile"', 'fit', 'Мои данные и норма', 'Рост, вес, цель, калории и белок') : ''}
      ${snd !== null ? `<div class="prow top"><span class="pic">${ic(snd ? 'vol' : 'mute')}</span><span class="sp"><b>Звуки</b><span class="small mute">Подход, отдых, конец тренировки, белок добран, еда записана, оплата</span>${isIOS ? '<span class="small mute">На iPhone звук слышно, если боковой переключатель не в беззвучном режиме.</span>' : ''}${snd ? '<button class="linkbtn small" type="button" data-act="sndtest">Послушать</button>' : ''}</span>${sw(snd, 'snd', 'Звуки')}</div>` : ''}
      ${go1('button', 'type="button" data-tab="inbox"', 'bell', 'Уведомления', 'Настраиваются в разделе Новости')}
      ${themeRow()}
    </div>
    ${S.d.contact ? `<div class="plist">${go1('a', `href="${esc(telHref(S.d.contact))}"`, 'phone', 'Позвонить нам', esc(phoneMask(S.d.contact).n === 9 ? phoneMask(S.d.contact).v : S.d.contact), true)}${go1('a', `href="${esc(tgHref(S.d.contact))}" target="_blank" rel="noopener"`, 'send', 'Написать в Telegram', '')}</div>` : ''}
    <div class="plist">
      ${go1('a', `href="/privacy?lang=${esc(I18.lang)}" target="_blank" rel="noopener"`, 'shield', 'Политика конфиденциальности', 'Какие данные храним и зачем')}
      ${go1('button', 'type="button" data-act="erase"', 'trash', 'Удалить мои данные', S.d.erase ? `Запрос отправлен ${fdl(S.d.erase.slice(0, 10))}` : 'Попросить удалить всё, что мы о вас храним')}
    </div>
    ${!standalone() ? `<p class="ptip">${ic('info', 's')}<span>${isIOS ? 'Совет: добавьте кабинет на экран «Домой» — «Поделиться» → «На экран „Домой“».' : 'Совет: добавьте кабинет на главный экран — меню браузера → «Установить приложение» или «Добавить на главный экран».'}</span></p>` : ''}
    <button class="pout" type="button" data-act="logout">${ic('logout', 's')} Выйти из кабинета</button>`);
}
/** Тема «Ритм» (2.0.0): как в телефоне, тёмная или светлая — выбор хранится на этом устройстве (theme.js). */
const THEMES = [['auto', 'Как в телефоне'], ['dark', 'Тёмная'], ['light', 'Светлая']];
function themeRow() {
  if (!window.RtTheme) return '';
  return `<div class="prow top"><span class="pic">${ic('moon')}</span><span class="sp"><b>Тема</b><span class="seg thm" role="group" aria-label="Тема">${THEMES.map(([k, n]) => `<button type="button" class="btn sm${k === RtTheme.mode ? ' on' : ''}" data-act="theme" data-k="${k}" aria-pressed="${k === RtTheme.mode}">${n}</button>`).join('')}</span></span></div>`;
}
/** Смена темы: новая раскрывается кругом от нажатой кнопки (если браузер умеет и движение не выключено). */
function setTheme(k, btn) {
  const done = () => { RtTheme.set(k); for (const b of $$('[data-act="theme"]')) { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } };
  if (!document.startViewTransition || calm() || !btn) return done();
  const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.documentElement.classList.add('wiping');
  const vt = document.startViewTransition(done);
  vt.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 450, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  vt.finished.finally(() => document.documentElement.classList.remove('wiping'));
}
/** «Удалить мои данные»: запрос владельцу (политика конфиденциальности, раздел 7). Есть оплаченная подписка или деньги
 *  на балансе — сначала позвоним и договоримся о возврате, поэтому сразу не стираем. */
function eraseSheet() {
  const d = S.d, at = d.erase;
  const head = (t) => `<div class="sh"><div><h2 id="sh-title">${t}</h2></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>`;
  if (at) return sheet(`${head('Запрос отправлен')}
    <p class="mt">Вы попросили удалить данные ${fdl(at.slice(0, 10))}. Мы удалим их в течение 30 дней.</p>
    <p class="mute">Передумали — позвоните или напишите нам.</p>
    <button class="btn pri block mt" type="button" data-act="close">Понятно</button>`);
  const money = (d.subs || []).some((x) => x.status !== 'done' && x.status !== 'stopped' && x.pay === 'paid') || ((d.balance && d.balance.credit) || 0) > 0;
  sheet(`${head('Удалить мои данные?')}
    <p class="mt">Удалим имя, телефон, адрес, историю доставок, данные трекера и уведомления. Суммы оплат останутся без имени — они нужны для учёта.</p>
    ${money ? '<div class="warnbox">У вас есть оплаченная подписка или деньги на балансе. Перед удалением позвоним и договоримся о возврате.</div>' : ''}
    <p class="mute">Удаляем в течение 30 дней. Вернуть данные потом будет нельзя.</p>
    <button class="btn danger block mt" type="button" data-act="erase-ok">Отправить запрос</button>
    <button class="btn ghost block" type="button" data-act="close">Отмена</button>`);
}
/** Радость: звук и салют (оплата, оформление, смена рациона). */
const yay = (sound) => { if (window.RtSound) RtSound.play(sound); if (window.RtFx) setTimeout(() => RtFx.celebrate($('#sheet h2') || null, 48), 120); };
const contactBtns = () => (S.d.contact ? `<a class="btn sm" href="${esc(telHref(S.d.contact))}">${ic('phone', 's')} Позвонить</a>` : '');
/** Возврат из Payme или Click: ждём подтверждения оплаты от платёжной системы. */
async function paidFlow(no) {
  history.replaceState(null, '', HOME);
  sheet(`<div class="sh"><div><h2 id="sh-title">Проверяем оплату</h2><div class="sub">Заказ №${esc(no)}</div></div></div><p class="mt" id="paid-msg">Ждём подтверждения от платёжной системы — обычно это несколько секунд…</p>`);
  for (let i = 0; i < 30; i++) {
    let r = null;
    try { r = await api('GET', '/api/my/checkout/' + encodeURIComponent(no)); } catch (e) { if (e.status === 404) break; }
    if (r && (r.status === 'paid' || r.status === 'cash')) {
      if (r.cid) { S.cid = r.cid; lsSet('rt_cid', r.cid); }
      S.tab = r.kind === 'topup' || r.late ? 'bal' : 'sub'; S.buy = null; await load();
      const x = `<button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button>`, ok = '<button class="btn pri block mt" type="button" data-act="close">Отлично</button>';
      yay('pay');
      if (r.kind === 'topup') return sheet(`<div class="sh"><div><h2 id="sh-title">Баланс пополнен</h2><div class="sub">Заказ №${esc(no)}</div></div>${x}</div><p class="mt"><span>Пополнение:</span> <b>${sum(r.amount)}</b><br><span>На балансе:</span> <b>${sum(r.balance || 0)}</b></p>${ok}`);
      if (r.late) return sheet(`<div class="sh"><div><h2 id="sh-title">Оплата прошла</h2><div class="sub">Заказ №${esc(no)}</div></div>${x}</div><p class="mt">Но рацион уже не успели поменять: ближайшая доставка готовится.</p><p><span>На балансе:</span> <b>${sum(r.balance || 0)}</b><br><span>Смените рацион ещё раз — зачтём эти деньги, или напишите нам.</span></p>${ok}`);
      return sheet(`<div class="sh"><div><h2 id="sh-title">Оплата прошла</h2><div class="sub">Заказ №${esc(no)}</div></div>${x}</div>
        <p class="mt">${r.kind === 'change' ? `Баланс пополнен, рацион изменён: с ${fdl(r.start)} — ${esc(r.name)}.</p><p>` : ''}${r.kind === 'change' ? '' : `Подписка «${esc(r.name)}» на ${dn(r.days)} оформлена. `}Первый день — ${fdl(r.start)}, первая доставка — ${r.eve === S.d.today ? 'сегодня' : fdl(r.eve)} с 19:00 до 22:00.</p>
        ${ok}`);
    }
    if (r && r.status === 'cancelled') break;
    await new Promise((ok) => setTimeout(ok, 2000));
  }
  const m = $('#paid-msg');
  if (m) m.innerHTML = `Оплата пока не подтверждена. Если деньги списались, подписка появится здесь в течение нескольких минут. Если нет — попробуйте ещё раз или напишите нам.<div class="row mt"><button class="btn pri" type="button" data-act="close">Понятно</button>${contactBtns()}</div>`;
}

/* ================= события ================= */
/* Нажатие с первого раза: пока палец на экране и чуть после (iPhone досылает «клик» не сразу), экран сам себя не перерисовывает —
   иначе кнопка под пальцем заменяется новой и нажатие теряется. */
let tapDown = false, tapPend = false, tapAt = 0;
document.addEventListener('pointerdown', () => { tapDown = true; }, true);
document.addEventListener('pointerup', () => { tapDown = false; tapPend = true; tapAt = Date.now(); }, true);
document.addEventListener('pointercancel', () => { tapDown = false; tapPend = false; }, true); // прокрутка — клика не будет
document.addEventListener('click', () => { tapPend = false; }, true); // нажатие дошло
function tapBusy() { return tapDown || (tapPend && Date.now() - tapAt < 450); }
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tab],[data-act]'); if (!t) return;
  if (t.dataset.tab) { e.preventDefault(); closeSheet(); return go(t.dataset.tab); }
  const a = t.dataset.act;
  if (a.startsWith('f-') && FIT) return FIT.click(t, a);
  if (a === 'snd' && window.RtSound) {
    const on = RtSound.toggle(); toast(on ? 'Звуки включены' : 'Звуки выключены'); if (on) RtSound.play('take');
    if (t.closest('#sheet')) profileSheet(); else redraw(); return;
  }
  if (a === 'chg') return changeSheet(t.dataset.id, t.dataset.plan);
  if (a === 'hint-skip') {
    try { await api('POST', '/api/my/plan-hint/skip', { cid: S.d.cid, sub_id: t.dataset.id, k: t.dataset.k }); } catch (err) { return toast(err.message); }
    S.d.planHint = null; if (S.f) S.f.planHint = null;
    toast('Хорошо, рацион оставляем'); return redraw();
  }
  if (a === 'erase') return eraseSheet();
  if (a === 'erase-ok') {
    t.disabled = true;
    try {
      const r = await api('POST', '/api/my/erase', { cid: S.d.cid });
      if (r.done) { lsSet('rt_cid', null); lsSet('rt_phone', null); S.d = null; S.buy = null; if (FIT) FIT.reset(); S.login = { phone: '', step: 'phone', until: 0, test: false }; closeSheet(); toast('Данные удалены'); return renderLogin(); }
      S.d.erase = r.at; eraseSheet();
    } catch (err) { toast(err.message); t.disabled = false; }
    return;
  }
  if (a === 'paybal') return payBalSheet(t.dataset.id);
  if (a === 'paybal-ok') {
    t.disabled = true;
    try {
      const r = await api('POST', '/api/my/sub/pay-balance', { cid: S.d.cid, sub_id: t.dataset.id });
      await load(); go('sub');
      sheet(`<div class="sh"><div><h2 id="sh-title">Оплачено с баланса</h2></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <p class="mt"><span>С баланса:</span> <b>${sum(r.take)}</b><br><span>На балансе:</span> ${sum(r.credit)}</p>${r.left ? `<p><span>Осталось оплатить:</span> <b>${sum(r.left)}</b></p>` : ''}
        <button class="btn pri block mt" type="button" data-act="close">Отлично</button>`);
      yay('pay');
    } catch (err) { toast(err.message); t.disabled = false; }
    return;
  }
  if (a === 'sndtest' && window.RtSound) { if (!RtSound.play('done')) toast('Звук не включился — коснитесь экрана ещё раз'); else if (window.RtFx) RtFx.celebrate(t, 24); return; }
  if (a === 'topamt') { const i = $('[data-form=topup] input[name=amount]'); if (i) { i.value = nf(+t.dataset.v); showErr(''); } return; }
  if (a === 'langmenu') return langOpen(t);
  if (a === 'retry') return load();
  if (a === 'phone') { S.login.step = 'phone'; return renderLogin(); }
  if (a === 'resend') { t.disabled = true; return sendCode(S.login.phone); }
  if (a === 'close' || (t.id === 'sheet')) return closeSheet();
  if (a === 'profile') return profileSheet();
  if (a === 'geomap') return geoPick(t.closest('[data-geo]'));
  if (a === 'geofill') { const f = t.closest('form'); if (t.dataset.d) f.elements.district.value = t.dataset.d; if (t.dataset.a) f.elements.addr.value = t.dataset.a; t.closest('[data-geo-sug]').hidden = true; return f.elements.addr.focus(); }
  if (a === 'logout') { await api('POST', '/api/my/logout').catch(() => {}); lsSet('rt_cid', null); S.d = null; S.buy = null; if (FIT) FIT.reset(); S.login.step = 'phone'; closeSheet(); return renderLogin(); }
  if (a === 'adv-edit') { S.adv = 'edit'; redraw(); const f = $('[data-form=prefs]'); if (f) f.scrollIntoView({ block: 'start' }); return; }
  if (a === 'adv-cancel' || a === 'adv-skip') { S.adv = a === 'adv-skip' ? 'skip' : ''; return redraw(); }
  if (a === 'rec-pick') { buyState().plan = t.dataset.k; redraw(); const x = $('#terms'); if (x) x.scrollIntoView({ block: 'center' }); return; }
  if (a === 'theme') return setTheme(t.dataset.k, t);
  if (a === 'renew') { S.buy = null; buyState(); S.buy.plan = t.dataset.plan; return go('buy'); }
  try {
    if (a === 'push-on') return pushOn();
    if (a === 'push-off') return pushOff();
    if (a === 'fremind') {
      const on = !S.d.client.fit_remind; t.disabled = true;
      await api('POST', '/api/my/fit/remind', { cid: S.cid, on });
      S.d.client.fit_remind = on; if (S.f && S.f.profile) S.f.profile.remind = on;
      toast(on ? 'Автонапоминания включены' : 'Автонапоминания выключены'); pushPaint(true);
    }
    if (a === 'push-test') { t.disabled = true; return pushTest(); }
  } catch (err) { toast(err.message); t.disabled = false; }
});
document.addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.act === 'who') { S.cid = t.value; lsSet('rt_cid', t.value); S.buy = null; return load(); }
  if (t.form && t.form.dataset.form === 'chg' && t.name === 'plan' && S.chg) { S.chg.plan = t.value; chgPaint(); const f = $('#sh-body .chgsum'); if (f) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  const f = t.form;
  if (f && f.dataset.form === 'register' && t.name === 'mode') { f.classList.toggle('fitonly', t.value === 'fit'); f.elements.addr.required = t.value !== 'fit'; return; }
  if (f && f.dataset.form === 'prefs' && t.type === 'radio') { for (const i of $$(`input[name="${t.name}"]`, f)) i.closest('label').classList.toggle('on', i.checked); return; }
  if (!f || f.dataset.form !== 'buy') return;
  const B = buyState();
  if (t.name === 'plan') {
    B.plan = t.value; $('#terms').innerHTML = terms(B); for (const l of $$('.pcard', f)) l.classList.toggle('on', l.querySelector('input').checked);
    const rec = $('.tile.rec'); if (rec) rec.outerHTML = advice();
  }
  if (t.name === 'term') { B.term = t.value; for (const l of $$('#terms label', f)) l.classList.toggle('on', l.querySelector('input').checked); }
  if (t.name === 'sun') {
    B.sun = t.value === '1'; for (const l of $$('.sunseg label', f)) l.classList.toggle('on', l.querySelector('input').checked);
    const sel = f.elements.start; if (sel) { sel.innerHTML = startOpts(B); B.start = sel.value; $('#eve-hint').textContent = eveHint(B); }
  }
  if (t.name === 'start') { B.start = t.value; $('#eve-hint').textContent = eveHint(B); }
  $('#buy-sum').innerHTML = buySum(B);
  const bp = $('#buy-pay'); if (bp) bp.innerHTML = payBtns(B);
});
/** Пустое поле телефона при фокусе — сразу «+998 », курсор в конце; без цифр номера при уходе — снова пустое (видна подсказка). */
function phoneFocus(t) { if (!phoneMask(t.value).n) { t.value = '+998 '; try { t.setSelectionRange(5, 5); } catch (_) {} } }
document.addEventListener('focusin', (e) => { const t = e.target; if (t.name === 'phone' && t.form && t.form.dataset.form === 'phone') phoneFocus(t); });
document.addEventListener('focusout', (e) => { const t = e.target; if (t.name === 'phone' && t.form && t.form.dataset.form === 'phone' && !phoneMask(t.value).n) t.value = ''; });
document.addEventListener('input', (e) => {
  const t = e.target;
  if (FIT && FIT.input(t)) return;
  if (t.name === 'phone' && t.form && t.form.dataset.form === 'phone') return phoneInput(t);
  if (t.name === 'amount' && t.form && t.form.dataset.form === 'topup') { const n = amtOf(t.value); t.value = n ? nf(Math.min(n, 20000000)) : ''; return; }
  if (t.name === 'code' && t.form && t.form.dataset.form === 'code') { t.value = t.value.replace(/\D/g, '').slice(0, 6); if (t.value.length === 6) { if (t.form.requestSubmit) t.form.requestSubmit(); else t.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); } }
});
document.addEventListener('submit', async (e) => {
  const f = e.target; e.preventDefault();
  const kind = f.dataset.form, btn = e.submitter || $('button[type=submit]', f);
  const data = Object.fromEntries(new FormData(f));
  if (kind && kind.startsWith('f-') && FIT) return FIT.submit(f, kind, data, btn);
  showErr('');
  if (btn) btn.disabled = true;
  try {
    if (kind === 'phone') { await sendCode(data.phone); return; }
    if (kind === 'chg' && S.chg) {
      const { o, plan } = S.chg; if (!plan) throw new Error('Выберите рацион');
      const r = await api('POST', '/api/my/change', { cid: S.d.cid, sub_id: S.chg.id, plan, provider: btn && btn.value ? btn.value : undefined });
      if (r.url) { location.href = r.url; return; }
      S.chg = null; await load(); go('sub');
      const money = r.extra ? `<span>С баланса:</span> <b>${sum(r.extra)}</b><br><span class="small mute"><span>На балансе:</span> ${esc(sum(r.balance || 0))}</span>` : r.credit ? `<span>На баланс:</span> <b>${sum(r.credit)}</b><br><span class="small mute">Зачтём при следующей подписке.</span>` : '';
      sheet(`<div class="sh"><div><h2 id="sh-title">Рацион изменён</h2><div class="sub">${esc(r.name)}</div></div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <p class="mt"><b>Новый рацион — с ${esc(fdl(r.from))}</b><br><span>Первая доставка — <span>${r.eve === S.d.today ? 'сегодня' : r.eve === addD(S.d.today, 1) ? 'завтра' : esc(fdl(r.eve))}</span> с 19:00 до 22:00.</span></p>${money ? `<p>${money}</p>` : ''}
        <button class="btn pri block mt" type="button" data-act="close">Отлично</button>`);
      yay(r.extra ? 'pay' : 'take');
      return;
    }
    if (kind === 'topup') {
      const n = amtOf(data.amount);
      if (n < 1000) throw new Error('Сумма — от 1 000 сум');
      const r = await api('POST', '/api/my/balance/topup', { cid: S.d.cid, amount: n, provider: btn && btn.value });
      if (r.url) { location.href = r.url; return; }
      return;
    }
    if (kind === 'code') { await api('POST', '/api/my/login', { phone: S.login.phone, code: data.code, lang: I18.lang }); S.login.step = 'phone'; await load(); return; }
    if (kind === 'register') {
      await api('POST', '/api/my/register', { ...data, lang: I18.lang }); await load();
      if (data.mode === 'fit' && FIT) { toast('Готово! Давайте посчитаем вашу норму'); S.fedit = true; go('home', true); } else { toast('Готово! Теперь можно выбрать рацион'); go('buy'); }
      return;
    }
    if (kind === 'prefs') {
      if (!data.goal) throw new Error('Выберите цель');
      const body = ['sex', 'age', 'height_cm', 'weight_kg'].some((k) => String(data[k] || '').trim());
      const ax = RtAct.read(f);
      if (body && !ax.life) throw new Error('Работа и быт — выберите, как проходит обычный день');
      const r = await api('POST', '/api/my/prefs', { cid: S.d.cid, goal: data.goal, meals: data.meals || 'full',
        ...(body ? { sex: data.sex || '', age: data.age, height_cm: data.height_cm, weight_kg: data.weight_kg, life: ax.life, sports: ax.sports } : {}) });
      S.adv = ''; S.buy = null; await load(); window.scrollTo(0, 0);
      toast(r.rec ? `Подобрали: «${r.rec.name}»` : 'Ответы сохранены');
      return;
    }
    if (kind === 'buy') {
      const B = buyState(), tm = S.d.shop.terms.find((x) => x.k === B.term);
      const where = S.d.client.addr ? {} : { district: data.district, addr: data.addr, mark: data.mark, lat: data.lat, lng: data.lng }; // из трекера — адреса ещё нет
      const r = await api('POST', '/api/my/buy', { cid: S.d.cid, plan: B.plan, days: tm.days, trial: tm.trial, start: B.start, sun: !!B.sun, provider: btn && btn.value, ...where });
      if (r.url) { location.href = r.url; return; }
      S.buy = null; await load(); go('sub');
      const payTxt = r.due > 0 ? `${r.credit ? `С баланса: ${sum(r.credit)}. ` : ''}<span>Курьеру при доставке:</span> ${sum(r.due)}.` : 'Оплачено с баланса.';
      sheet(`<div class="sh"><div><h2 id="sh-title">Подписка оформлена</h2>${r.no ? `<div class="sub">Заказ №${esc(r.no)}</div>` : ''}</div><button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
        <p class="mt">Первый день — ${fdl(r.start)}, первая доставка — ${r.eve === S.d.today ? 'сегодня' : fdl(r.eve)} с 19:00 до 22:00.</p><p>${payTxt}</p><button class="btn pri block mt" type="button" data-act="close">Отлично</button>`);
      yay('pay');
      return;
    }
  } catch (err) {
    if (err.status === 401) { S.d = null; return renderLogin(); }
    showErr(err.message);
  } finally { if (btn && document.contains(btn)) btn.disabled = false; }
});
/** Обновлять данные можно, когда клиент ничего не вводит: нет открытого окна и он не на «Купить» и не в трекере. */
const quiet = () => S.d && S.d.cid && $('#sheet') && (window.RtMotion ? !RtMotion.isOpen($('#sheet')) : $('#sheet').hidden) && S.tab !== 'buy' && S.tab !== 'bal' && !(FIT && FIT.TABS_F.has(S.tab)) && !tapBusy();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (quiet()) load();
  // вернулись в трекер (например, на следующий день) — свежие итоги дня, если ничего не открыто
  else if (FIT && S.d && FIT.TABS_F.has(S.tab) && $('#sheet') && (window.RtMotion ? !RtMotion.isOpen($('#sheet')) : $('#sheet').hidden) && !$('#view input:focus')) FIT.load();
});

/* ================= запуск ================= */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => { swReg = r; }).catch(() => {});
I18.ready().then(load);
setInterval(() => { if (document.visibilityState === 'visible' && quiet()) load(); }, 120000);
})();

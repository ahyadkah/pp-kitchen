'use strict';
// Сайт ritmo-food.uz — одна страница на трёх языках (/ — русский, /uz, /en). Цены, рационы, калории
// и меню недели берутся из той же базы, что видит программа: владелец меняет цену — сайт показывает новую.
// «Заказать питание» и «Войти» ведут в личный кабинет на адресе программы (ritmo-app.uz).
// Тексты написаны по-русски; узбекский и английский — из словарей i18n/*.txt (server/i18n.js).
const dom = require('./domain');
const cabinet = require('./cabinet');
const pay = require('./pay');
const time = require('./time');
const I = require('./i18n');
const A = require('../public/activity.js'); // 2.6.0: работа и быт + виды спорта для нормы калорий
const MEALK = require('./menu.json').mealKcal; // ккал приёмов пищи в Ritmo Balance — для подписи к рисунку «Рацион на день»

const LANGS = ['ru', 'uz', 'en'];
const PATH = { ru: '/', uz: '/uz', en: '/en' };
const LCODE = { ru: 'RU', uz: 'UZ', en: 'EN' };
const LNAME = { ru: 'Русский', uz: 'O‘zbekcha', en: 'English' };
const PRIV = { ru: '/privacy', uz: '/uz/privacy', en: '/en/privacy' }; // политика конфиденциальности
const OG_LOCALE = { ru: 'ru_RU', uz: 'uz_UZ', en: 'en_US' };
/** Как ещё пишут название — для поиска (schema.org alternateName). */
const ALIASES = ['Ritmo Food', 'ritmo-food.uz', 'Ритмо', 'Ritmo Namangan', 'Ritmo Наманган'];
const WD = {
  ru: ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'],
  uz: ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
/** Рационы: для чего и какие приёмы пищи (как в кабинете клиента, public/my.js). */
const PLAN_D = { mini: 'Мягкое снижение веса', lite: 'Снижение веса', bal: 'Баланс и поддержание формы', bal2: 'Поддержание при активном дне', sport: 'Для тренировок', max: 'Много движения и набор', mass: 'Набор массы', ou: 'Обед и ужин', brk: 'Завтрак и перекус' };
const MEALS_T = { mini: 'завтрак, перекус, обед, ужин', lite: 'завтрак, перекус, обед, ужин', ou: 'обед и ужин', brk: 'завтрак и перекус' };
const mealsOf = (k) => MEALS_T[k] || 'завтрак, перекус, обед, полдник, ужин';
/** Подбор рациона: те же вопросы и слова, что в кабинете. */
const GOAL_O = [['lose', 'Похудеть'], ['keep', 'Держать вес'], ['gain', 'Набрать массу']];
// «Что привозить» убрано из формы (1.65.0): рацион подбираем только на весь день — поле meals=full скрытое
// 2.6.0: вместо пяти уровней активности — «работа и быт» и виды спорта (public/activity.js); старые ссылки с activity=… считаются как раньше

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
/** Число по-русски: «89 000» (неразрывный пробел); переводчик сам сделает «89,000» для английского. */
const nf = (n) => String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const wdOf = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const MEAL5 = ['Завтрак', 'Перекус', 'Обед', 'Полдник', 'Ужин'];
/** «Ритм дня» (2.0.0): ккал каждого приёма для рациона — доли приёмов из Ritmo Balance (menu.json), у рационов на 4 приёма нет полдника. */
function mealSplit(p) {
  const on = MEAL5.filter((m) => p.meals >= 5 || m !== 'Полдник'), tot = on.reduce((a, m) => a + MEALK[m], 0);
  return MEAL5.map((m) => (on.includes(m) ? Math.round(MEALK[m] / tot * p.kcal / 10) * 10 : 0));
}
const dn = (n) => { const m10 = n % 10, m100 = n % 100; return `${n} ${m10 === 1 && m100 !== 11 ? 'день' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'дня' : 'дней'}`; };
/** «N час / часа / часов» — для срока хранения. */
const hn = (n) => { const m10 = n % 10, m100 = n % 100; return `${n} ${m10 === 1 && m100 !== 11 ? 'час' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'часа' : 'часов'}`; };
const pct = (v) => String(v).replace('.', ',');
const phoneFmt = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^998/, ''); return d.length === 9 ? `+998 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7)}` : String(p || ''); };
const telHref = (p) => 'tel:+998' + String(p || '').replace(/\D/g, '').replace(/^998/, '');
const tgHref = (p) => 'https://t.me/+998' + String(p || '').replace(/\D/g, '').replace(/^998/, '');

/** Номер дня в 14-дневном цикле меню (как menuIdx в public/app.js). Нерабочий день (воскресенье) — из другой недели меню. */
function menuIdx(D, c) {
  let n = 0;
  if (D >= c.menuStart) { for (let x = c.menuStart; x < D; x = time.addDays(x, 1)) if (c.workdays.includes(wdOf(x))) n++; } else { for (let x = D; x < c.menuStart; x = time.addDays(x, 1)) if (c.workdays.includes(wdOf(x))) n--; }
  // воскресенье (у тех, кто ест и в него): блюда из другой недели меню — день на 7 дальше, чем у следующего рабочего дня
  if (!c.workdays.includes(wdOf(D))) n += 7;
  return ((n % 14) + 14) % 14;
}
/** Данные страницы: всё живое — из настроек и меню программы. */
function data(c = dom.cfg()) {
  const sell = dom.SALE.filter((k) => +c.prices[k] > 0 && +c.kcal[k] > 0); // Duo и Morning сняты с продажи (1.57.0)
  const plan = (k) => ({ k, name: dom.PLAN_N[k], kcal: +c.kcal[k], day: +c.prices[k], meals: dom.MEALS_N[k] || 5 });
  const full = sell.map(plan), all = full;
  const cab = { cash: false, cutoff: 15, on: true, signup: true, ...(c.cabinet || {}) };
  const prov = pay.available(c);
  return {
    c, full, all, cab,
    online: prov.filter((p) => p.online).map((p) => p.name), cash: prov.some((p) => p.id === 'cash'),
    minDay: full.length ? Math.min(...full.map((p) => p.day)) : 0,
    kcalMin: full.length ? Math.min(...full.map((p) => p.kcal)) : 0, kcalMax: full.length ? Math.max(...full.map((p) => p.kcal)) : 0,
    disc: [6, 12, 24].map((d) => ({ d, pct: +(c.disc[String(d)] || 0) })).filter((x) => x.pct > 0), trialPct: +c.trialPct || 0,
    phone: phoneFmt(dom.smsPhone(c)), label: c.label || {},
    ig: (c.social || {}).instagram || '', tg: (c.social || {}).telegram || '',
    delivery: (c.delivery || []).filter((x) => x && x.days && x.days.length),
    // каждый вечер на завтра (в субботу — и на воскресенье с понедельником), а не «через день сразу на 2 дня»
    daily: (c.delivery || []).every((x) => !x || !x.days || x.days.length <= 1 || (x.eve === 6 && x.days.every((w) => w === 0 || w === 1))),
  };
}

// ================= подбор рациона =================
const int = (v, a, b) => { const n = Number(String(v == null ? '' : v).replace(',', '.').trim()); return Number.isFinite(n) && n >= a && n <= b ? n : null; };
/** Ответы анкеты (из адреса страницы или запроса /api/site/pick) → рекомендация той же функцией, что в кабинете. */
function pick(q, c = dom.cfg()) {
  const f = {
    goal: dom.GOALS.includes(q.goal) ? q.goal : '', meals: 'full', // старые ссылки с meals=ou / brk тоже ведут к рациону на весь день
    sex: ['m', 'f'].includes(q.sex) ? q.sex : '', age: String(q.age || '').slice(0, 3), height_cm: String(q.height_cm || '').slice(0, 3), weight_kg: String(q.weight_kg || '').slice(0, 5),
    activity: dom.ACTS.includes(q.activity) ? q.activity : 'low',
    ...A.fromQuery(q),
  };
  if (!q.goal) return { f, rec: null, err: null, asked: false };
  if (!f.goal) return { f, rec: null, err: 'Выберите цель', asked: true };
  const age = int(f.age, 14, 100), h = int(f.height_cm, 120, 230), w = int(f.weight_kg, 30, 300);
  const any = f.sex || f.age || f.height_cm || f.weight_kg;
  if (any && !(f.sex && age && h && w)) return { f, rec: null, err: 'Чтобы посчитать норму, укажите пол, возраст (14–100), рост (120–230 см) и вес (30–300 кг) — или оставьте эти поля пустыми.', asked: true };
  // новая анкета: «работа и быт» не выбрана — считаем сидячей (так и пишем в объяснении); старая ссылка с activity=… — по уровню
  const life = f.life || (q.activity && !q.life ? '' : 'sit');
  const cl = { goal: f.goal, pref_meals: f.meals, sex: f.sex || null, birth_year: age ? Number(time.today().slice(0, 4)) - Math.round(age) : null, height_cm: h, weight_kg: w, activity: f.activity, life, sports: f.sports };
  const rec = cabinet.recommend(cl, c);
  return { f, rec, err: rec ? null : 'Не нашли подходящий рацион — позвоните нам, подберём вместе.', asked: true };
}

// ================= разметка =================
const MARK = '<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="23" fill="#0c1410"/><polygon points="50.00,15.00 60.25,25.25 74.75,25.25 74.75,39.75 85.00,50.00 74.75,60.25 74.75,74.75 60.25,74.75 50.00,85.00 39.75,74.75 25.25,74.75 25.25,60.25 15.00,50.00 25.25,39.75 25.25,25.25 39.75,25.25" fill="none" stroke="#eef3e8" stroke-width="6.00" stroke-linejoin="round"/><polygon points="56.51,34.29 59.20,40.80 65.71,43.49 63.01,50.00 65.71,56.51 59.20,59.20 56.51,65.71 50.00,63.01 43.49,65.71 40.80,59.20 34.29,56.51 36.99,50.00 34.29,43.49 40.80,40.80 43.49,34.29 50.00,36.99" fill="#c6f432"/></svg>';
const ICON = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  // восьмиконечная звезда из нашей иконки (внутренняя, салатовая) — для маркеров и значков
  star: '<polygon points="16.56,1.00 18.44,5.56 23.00,7.44 21.11,12.00 23.00,16.56 18.44,18.44 16.56,23.00 12.00,21.11 7.44,23.00 5.56,18.44 1.00,16.56 2.89,12.00 1.00,7.44 5.56,5.56 7.44,1.00 12.00,2.89" fill="currentColor" stroke="none"/>',
  phone: '<path d="M6.6 3.5h2.6l1.4 4-1.9 1.3a12 12 0 0 0 6.5 6.5l1.3-1.9 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
  send: '<path d="M21 3.5L10.2 14.3M21 3.5l-6.6 17-4.2-6.2L4 10.1z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.4-3.6 4.2-5.4 7.5-5.4s6.1 1.8 7.5 5.4"/>',
  insta: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".9" fill="currentColor" stroke="none"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.8 3.9 5.8 3.9 9s-1.3 6.2-3.9 9c-2.6-2.8-3.9-5.8-3.9-9S9.4 5.8 12 3z"/>',
};
const ic = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

/** Выбор языка — как в программе и кабинете: глобус, код языка и стрелка; список языков открывается по нажатию
    (<details> работает и без скрипта; site.js закрывает список по Esc и нажатию мимо). */
function langPicker(lang, hrefOf) {
  const T = (x) => esc(I.tr(x, lang));
  const opts = LANGS.map((l) => `<a class="lm-o${l === lang ? ' sel' : ''}" href="${hrefOf(l)}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}><span>${esc(LNAME[l])}</span><small>${LCODE[l]}</small>${l === lang ? ic('check', 's') : ''}</a>`).join('');
  return `<details class="lpick"><summary class="lsel" aria-label="${T('Язык')}: ${esc(LNAME[lang])}">${ic('globe')}<span class="lc">${LCODE[lang]}</span>${ic('down', 'dn')}</summary><div class="lmenu"><p class="lm-h">${T('Язык сайта')}</p>${opts}</div></details>`;
}

/** Картинка с вариантами ширины: браузер берёт нужный размер сам. */
function img(asset, name, widths, sizes, alt, { cls = '', eager = false, w, h } = {}) {
  const set = widths.map((x) => `${asset(`/site/img/${name}-${x}.webp`)} ${x}w`).join(', ');
  return `<img class="${cls}" src="${asset(`/site/img/${name}-${widths[widths.length - 1]}.webp`)}" srcset="${set}" sizes="${sizes}" alt="${esc(alt)}" width="${w}" height="${h}"${eager ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}>`;
}

function render(lang, o) {
  const { asset, app, site, q, splash = '' } = o;
  const D = data();
  const T = (s) => esc(I.tr(s, lang)).replace(/\+\d+…\+\d+ °C/g, (m) => `<span class="nw">${m}</span>`).replace(/(\d) (дня|дней|день|kun|kunlik|days?)\b/g, '$1\u00a0$2');
  const order = (k) => `${app}/?${k ? `plan=${encodeURIComponent(k)}` : 'buy=1'}&lang=${lang}`;
  const N = (v) => (lang === 'en' ? nf(v).replace(/\u00a0/g, ',') : nf(v)); // число вне переводимой фразы
  const login = `${app}/?lang=${lang}`;
  const P = pick(q || {}, D.c);
  const tel = D.phone ? telHref(D.phone) : '';
  const tg = D.phone ? tgHref(D.phone) : ''; // «Написать в Telegram» — чат с номером
  const tgc = D.tg ? `https://t.me/${D.tg}` : ''; // Telegram-канал
  const ig = D.ig ? `https://instagram.com/${D.ig}` : '';

  const nav = [['#plans', 'Рационы'], ['#how', 'Как это работает'], ['#pick', 'Подбор'], ['#faq', 'Вопросы']];

  // ---------- шапка и первый экран ----------
  const head = `<header class="top"><div class="wrap top-in">
    <a class="brand" href="${PATH[lang]}" aria-label="Ritmo">${MARK}<span class="wm">ritmo<b>.</b></span></a>
    <nav class="links" aria-label="${T('Разделы')}">${nav.filter(([h]) => h !== '#how').map(([h, n]) => `<a href="${h}">${T(n)}</a>`).join('')}</nav>
    <span class="sp"></span>
    ${langPicker(lang, (l) => PATH[l])}
    ${D.phone ? `<a class="hcall" href="${tel}" aria-label="${T('Позвонить')}: ${esc(D.phone)}">${ic('phone')}<span>${esc(D.phone)}</span></a>` : ''}
    <a class="btn pri sm cab-btn" href="${login}">${ic('user')}<span class="t-full">${T('Личный кабинет')}</span><span class="t-short">${T('Кабинет')}</span></a>
  </div></header>`;

  // ---------- первый экран (2.0.0 «Ритм», упрощён в 2.1.0): слоган, заголовок, одна фраза и кнопки «Заказать в личном кабинете» и «Заказать по звонку» (2.1.2: вместо цены); справа (на телефоне — ниже) «Ритм дня» ----------
  const pi = Math.max(0, D.full.findIndex((p) => p.k === dom.POPULAR)), p0 = D.full[pi] || { k: '', name: '', kcal: 0, day: 0, meals: 5 };
  const hmax = Math.max(1, ...D.full.map((p) => Math.max(...mealSplit(p))));
  const hcls = (v) => `h${Math.round(v / hmax * 20)}`; // высота столбика — класс h0…h20 (CSP: без style в разметке)
  const s0 = mealSplit(p0);
  const rh = { plans: D.full.map((p) => ({ n: p.name, k: N(p.kcal), p: N(p.day), m: mealSplit(p).map((v) => (v ? N(v) : '—')), h: mealSplit(p).map(hcls), u: order(p.k), meals: p.meals >= 5 ? 5 : 4 })),
    meals: { 4: I.tr('4 приёма', lang), 5: I.tr('5 приёмов', lang) } };
  const rhythm = D.full.length ? `<div class="rhythm" data-rhythm="${esc(JSON.stringify(rh))}">
      <div class="rh-top"><h2 class="rh-t">${T('Ритм дня')}</h2><span class="rh-name"><span data-rh="n">${esc(p0.name)}</span> · <span data-rh="meals">${T(p0.meals >= 5 ? '5 приёмов' : '4 приёма')}</span></span></div>
      <div class="rh-bars" aria-hidden="true">${MEAL5.map((m, i) => `<div class="rh-col${s0[i] ? '' : ' off'}" data-rh="c${i}"><div class="rh-stk"><span class="rh-v" data-rh="v${i}">${s0[i] ? N(s0[i]) : '—'}</span><i class="${hcls(s0[i])}${m === 'Обед' ? ' peak' : ''}" data-rh="b${i}"></i></div><span class="rh-l">${T(m)}</span></div>`).join('')}</div>
      <div class="rh-pills" role="radiogroup" aria-label="${T('Рацион')}">${D.full.map((p, i) => `<button type="button" role="radio" aria-checked="${i === pi}" data-rh-i="${i}">${esc(p.name.replace(/^Ritmo\s+/, ''))}</button>`).join('')}</div>
      <div class="rh-slide"><input type="range" min="0" max="${D.full.length - 1}" step="1" value="${pi}" aria-label="${T('Рацион')}" aria-valuetext="${esc(p0.name)}" data-rh-range><div class="rh-ends"><span class="num">${N(D.full[0].kcal)}</span><span>${T('Потяните, чтобы выбрать рацион')}</span><span class="num">${N(D.full[D.full.length - 1].kcal)}</span></div></div>
      <div class="rh-sum"><div><b class="num" data-rh="k">${N(p0.kcal)}</b><span>${T('ккал в день')}</span></div><div><b class="num lime" data-rh="p">${N(p0.day)}</b><span>${T('сум в день')}</span></div></div>
      <a class="btn lime lg rh-go" href="${order(p0.k)}" data-rh="u"><span>${T('Заказать')} <span data-rh="n2">${esc(p0.name)}</span></span>${ic('arrow')}</a>
    </div>` : '';
  const hero = `<section class="hero" aria-labelledby="h1">
    <div class="orn" aria-hidden="true"></div>
    <div class="wrap hero-in"><div class="hero-txt">
      <p class="slogan">${T('Еда в твоём ритме')}</p>
      <h1 id="h1">${T('Правильное питание с доставкой в Намангане')}</h1>
      <p class="lead">${T(`Рационы на ${nf(D.kcalMin)}–${nf(D.kcalMax)} ккал в день. Готовим днём, привозим вечером накануне — утром завтрак уже в холодильнике.`)}</p>
      <div class="acts"><a class="btn lime lg" href="${order()}">${T('Заказать в личном кабинете')}${ic('arrow')}</a>${D.phone ? `<a class="btn ghost-l lg" href="${tel}" title="${esc(D.phone)}">${ic('phone')}${T('Заказать по звонку')}</a>` : ''}</div>
    </div>${rhythm}</div>
  </section>`;

  // ---------- рационы и цены ----------
  // точки под лентой-каруселью (видны только на телефоне); какая сейчас на экране — отмечает site.js
  const dots = (n) => `<div class="dots" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>`;
  const row = (p) => `<li class="plan${p.k === dom.POPULAR ? ' hit' : ''}">
      <div class="p-name"><h3>${esc(p.name)}${p.k === dom.POPULAR ? ` <span class="hitb">${ic('star', 's')}${T('Чаще выбирают')}</span>` : ''}</h3><p>${T(PLAN_D[p.k] || '')}</p>${p.meals >= 4 ? `<p class="mute">${T(mealsOf(p.k))}</p>` : ''}</div>
      <div class="p-kcal"><b>${N(p.kcal)}</b><span>${T('ккал в день')}</span></div>
      <div class="p-price"><b>${N(p.day)}</b><span>${T('сум в день')}</span></div>
      <a class="btn ghost sm" href="${order(p.k)}" aria-label="${T('Заказать питание')}: ${esc(p.name)}">${T('Заказать')}</a>
    </li>`;
  const plans = `<section class="band white" id="plans" aria-labelledby="h-plans"><div class="wrap plans-in">
    <div class="plans-side">
      <h2 id="h-plans">${T('Рационы и цены')}</h2>
      <p class="lead">${T('Цена — за день. Чем длиннее подписка, тем дешевле день.')}</p>
      <ul class="chips">${D.disc.map((x) => `<li><b>${T(dn(x.d))}</b><span>−${pct(x.pct)}%</span></li>`).join('')}${D.trialPct ? `<li class="lime"><b>${T('Пробные 2 дня')}</b><span>−${pct(D.trialPct)}%</span></li>` : ''}</ul>
      <p class="small mute">${T('Пробные дни — один раз на человека.')}</p>
      <div class="ph side-pic">${img(asset, 'salad', [600, 900], '(min-width: 960px) 34vw, 100vw', T('Свежие овощи и салат на светлом столе'), { w: 900, h: 1125 })}</div>
    </div>
    <div class="plans-list">
      <p class="kicker">${T('На весь день')}</p>
      <ul class="plist car">${D.full.map(row).join('')}</ul>${dots(D.full.length)}
    </div>
  </div></section>`;

  // ---------- как это работает ----------
  const payStep = D.online.length
    ? [T('Оплатите онлайн'), `${T('Прямо в кабинете')}: ${esc(D.online.join(', '))}.${D.cash ? ' ' + T('Можно и наличными курьеру.') : ''}`]
    : D.cash ? [T('Оплатите курьеру'), T('Наличными при первой доставке. Онлайн-оплата скоро появится.')]
      : [T('Подтвердите заказ'), T('Онлайн-оплата скоро появится — пока оформим по телефону.')];
  const steps = [
    [T('Выберите рацион'), T('В личном кабинете: рацион, срок и первый день. Вход — по номеру телефона и коду из SMS.')],
    payStep,
    [T('Получите вечером'), T(D.daily ? `Курьер привозит еду каждый вечер накануне, с 19:00 до 22:00. Заказ до ${D.cab.cutoff}:00 — можно привезти уже сегодня.` : `Курьер привозит еду накануне с 19:00 до 22:00, сразу на 1–2 дня. Заказ до ${D.cab.cutoff}:00 — можно привезти уже сегодня.`)],
    [T('Ешьте по графику'), T(`Каждый приём — в своём контейнере с наклейкой: блюдо, калории, срок. Храните в холодильнике при ${D.label.store || '+2…+6 °C'}.`)],
  ];
  // «Сегодня в меню» (2.1.0): на телефоне вместо ленты фото — блюда нашего меню на сегодня: приём, блюдо, ккал и белки, жиры, углеводы
  // порции Ritmo Balance по техкартам (menu.json: продукты в граммах × nutr на 100 г). Меню — по циклу из «Настроек», каждый день своё.
  const MN = dom.menu(), day = MN.days[menuIdx(time.today(), D.c)] || [];
  const gal = day.map(([m, dish, ing]) => {
    const v = [0, 0, 0, 0]; for (const [n, g] of ing) { const x = MN.nutr[n]; if (x) for (let i = 0; i < 4; i++) v[i] += (g / 100) * x[i]; }
    const [k, pr, fa, ca] = v.map((x) => Math.round(x)), e = Math.max(1, pr * 4 + fa * 9 + ca * 4), w1 = pr * 4 / e * 100, w2 = fa * 9 / e * 100;
    return `<article class="dish"><p class="dish-m">${T(m)}</p><h3 class="dish-n">${T(dish)}</h3><p class="dish-k"><b>${N(Math.round(k / 10) * 10)}</b> ${T('ккал')}</p>
      <svg class="dish-bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="p" x="0" y="0" width="${w1.toFixed(1)}" height="8"/><rect class="f" x="${w1.toFixed(1)}" y="0" width="${w2.toFixed(1)}" height="8"/><rect class="c" x="${(w1 + w2).toFixed(1)}" y="0" width="${(100 - w1 - w2).toFixed(1)}" height="8"/></svg>
      <ul class="dish-mac"><li class="p">${T('белки')} <b>${T(`${pr} г`)}</b></li><li class="f">${T('жиры')} <b>${T(`${fa} г`)}</b></li><li class="c">${T('углеводы')} <b>${T(`${ca} г`)}</b></li></ul></article>`;
  });
  const how = `<section class="band" id="how" aria-labelledby="h-how"><div class="wrap how-in">
    <div class="how-txt">
      <h2 id="h-how">${T('Как это работает')}</h2>
      <ol class="steps car">${steps.map(([h, p], i) => `<li><span class="n">${i + 1}</span><div><h3>${h}</h3><p>${p}</p></div></li>`).join('')}</ol>${dots(steps.length)}
      ${gal.length ? `<p class="kicker gal-k">${T('Сегодня в меню')} · Ritmo Balance</p><div class="gal car">${gal.join('')}</div>${dots(gal.length)}` : ''}
    </div>
    <div class="ph how-pic">${img(asset, 'box', [800, 1200], '(min-width: 960px) 44vw, 100vw', T('Рис, курица и овощи в контейнере'), { w: 1200, h: 900 })}</div>
  </div></section>`;

  // ---------- личный кабинет ----------
  const feats = ['Дни доставки и сколько дней осталось', 'Покупка и продление подписки', 'Подбор рациона по норме калорий', 'Дневник веса', 'Новости кухни и уведомления', 'Язык кабинета и SMS: русский, узбекский или английский'];
  const cab = `<section class="band limeb" id="cabinet" aria-labelledby="h-cab"><div class="wrap cab-in">
    <div class="cab-txt">
      <h2 id="h-cab">${T('Всё о подписке — в личном кабинете')}</h2>
      <p class="lead">${T('Вход по номеру телефона и коду из SMS, без пароля. Если вы уже наш клиент, ваша подписка уже там.')}</p>
      <ul class="ticks">${feats.map((f) => `<li>${ic('star')}<span>${T(f)}</span></li>`).join('')}</ul>
      <div class="acts"><a class="btn lime lg" href="${login}">${T('Войти в кабинет')}${ic('arrow')}</a></div>
    </div>
    <div class="phone">${img(asset, `cab-${lang}`, [390, 600], '(min-width: 960px) 300px, 70vw', T('Личный кабинет Ritmo на телефоне'), { w: 600, h: 1298 })}</div>
  </div></section>`;

  // ---------- подбор рациона ----------
  const seg = (name, opts, cur, cls = '') => `<div class="seg ${cls}" role="radiogroup">${opts.map(([v, n, h]) => `<label><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span class="t">${T(n)}</span>${h ? `<span class="h">${T(h)}</span>` : ''}</label>`).join('')}</div>`;
  const f = P.f;
  const pickSec = `<section class="band white" id="pick" aria-labelledby="h-pick"><div class="wrap pick-in">
    <div class="pick-form">
      <h2 id="h-pick">${T('Подберём рацион под вас')}</h2>
      <p class="lead">${T('Ответьте на несколько вопросов — посчитаем норму калорий и подскажем, какой рацион подходит.')}</p>
      <form class="form" method="get" action="${PATH[lang]}#pick" data-pick data-lang="${lang}" data-start="${P.asked ? 2 : 0}" data-steps="${esc(JSON.stringify([1, 2, 3].map((n) => I.tr(`Шаг ${n} из 3`, lang))))}" novalidate>
        <div class="wiz-top wide" hidden><div class="wiz-bar" aria-hidden="true"><i></i><i></i><i></i></div><div class="wiz-n"><span data-wiz-n></span><button type="button" class="wiz-back" data-wiz-back>${ic('arrow', 'bk')}${T('Назад')}</button></div></div>
        <fieldset class="wide step" data-step="1"><legend>${T('Ваша цель')}</legend>${seg('goal', GOAL_O, f.goal)}</fieldset>
        <input type="hidden" name="meals" value="${esc(f.meals || 'full')}">
        <div class="wide step step2" data-step="2">
          <fieldset class="wide"><legend>${T('Пол')}</legend>${seg('sex', [['f', 'Женщина'], ['m', 'Мужчина']], f.sex)}</fieldset>
          <label class="f">${T('Возраст, лет')}<input name="age" inputmode="numeric" maxlength="3" value="${esc(f.age)}" autocomplete="off"></label>
          <label class="f">${T('Рост, см')}<input name="height_cm" inputmode="numeric" maxlength="3" value="${esc(f.height_cm)}" autocomplete="off"></label>
          <label class="f">${T('Вес, кг')}<input name="weight_kg" inputmode="decimal" maxlength="5" value="${esc(f.weight_kg)}" autocomplete="off"></label>
          <div class="wide wiz-only"><button type="button" class="btn pri lg" data-wiz-next>${T('Дальше')}</button></div>
        </div>
        <fieldset class="wide step" data-step="3"><legend>${T('Активность')}</legend>${A.html({ life: f.life, sports: f.sports, flavor: 'site', T: (x) => I.tr(x, lang) })}</fieldset>
        <p class="hint wide">${T('Пол, возраст, рост и вес можно не указывать — тогда подскажем по цели. Расчёт ориентировочный (формула Миффлина — Сан Жеора) и не заменяет совет врача.')}</p>
        <div class="wide"><button class="btn pri lg" type="submit">${T('Подобрать рацион')}</button></div>
      </form>
    </div>
    <div class="pick-side">
      <div class="pick-out" id="pick-out" aria-live="polite">${pickResult(P, lang, order)}</div>
      <div class="ph pick-pic">${img(asset, 'oats', [600, 900], '(min-width: 960px) 36vw, 100vw', T('Овсянка с ягодами и семечками'), { w: 900, h: 1125 })}</div>
    </div>
  </div></section>`;

  // ---------- вопросы ----------
  const wdl = (d) => (lang === 'ru' ? WD.ru[d].toLowerCase() : WD[lang][d]);
  const sched = [...D.delivery].sort((a, b) => ((a.eve + 6) % 7) - ((b.eve + 6) % 7)).map((x) => `<li><b>${esc(WD[lang][x.eve])}</b> ${ic('arrow', 's')} ${x.days.map((d) => esc(wdl(d))).join(', ')}</li>`).join('');
  const off = [0, 1, 2, 3, 4, 5, 6].filter((d) => !D.c.workdays.includes(d)).map(wdl);
  const faq = [
    [T('Когда привозите?'), `<p>${T(D.daily ? 'Каждый вечер накануне, с 19:00 до 22:00:' : 'Вечером накануне, с 19:00 до 22:00, сразу на один-два дня:')}</p><ul class="sched">${sched}</ul>${off.length ? `<p>${T('Выходной')}: ${esc(off.join(', '))}.</p>` : ''}`],
    [T('А в воскресенье?'), `<p>${T('По желанию: при оформлении подписки выберите, с воскресеньями или без. Еду на воскресенье привозим в субботу вечером вместе с понедельником. Цена дня та же.')}</p>`],
    [T('Куда доставляете?'), `<p>${T('По Намангану — до двери. Адрес и точку на карте вы указываете в личном кабинете.')}</p>`],
    [T('Как хранить и разогревать?'), `<p>${T(`В холодильнике при ${D.label.store || '+2…+6 °C'}. Срок — ${hn(+D.label.shelf || 48)} с приготовления, он есть на наклейке. Разогрейте 1–2 минуты в микроволновке.`)}</p>`],
    [T('Можно убрать продукты, которые я не ем?'), `<p>${T('Да. Напишите нам, что вы не едите, — кухня заменит блюдо на другое из меню.')}</p>`],
    [T('Можно попробовать перед подпиской?'), `<p>${D.trialPct ? T(`Да: пробные 2 дня со скидкой ${pct(D.trialPct)}%, один раз на человека.`) : T('Да: начните с подписки на 6 дней.')}</p>`],
    [T('Как оплатить?'), `<p>${D.online.length ? `${T('Онлайн в личном кабинете')}: ${esc(D.online.join(', '))}.${D.cash ? ' ' + T('Или наличными курьеру.') : ''}` : D.cash ? T('Наличными курьеру при первой доставке. Онлайн-оплата скоро появится.') : T('Онлайн-оплата скоро появится. Пока позвоните или напишите нам — оформим подписку и подскажем, как оплатить.')}</p>`],
  ];
  // 2.1.1: на компьютере — две колонки, как у других разделов: заголовок слева (стоит на месте при прокрутке), вопросы справа
  const faqSec = `<section class="band" id="faq" aria-labelledby="h-faq"><div class="wrap faq-in">
    <div class="faq-side"><h2 id="h-faq">${T('Частые вопросы')}</h2>${D.phone ? `<p class="lead">${T('Не нашли ответ? Позвоните — подскажем и поможем оформить заказ.')}</p><a class="faq-call" href="${tel}">${ic('phone')}<span>${esc(D.phone)}</span></a>` : ''}</div>
    <div class="faq">${faq.map(([qq, a]) => `<details class="qa"><summary><h3>${qq}</h3>${ic('down', 'chev')}</summary><div class="qa-a">${a}</div></details>`).join('')}</div>
  </div></section>`;

  // ---------- заказ по телефону и подвал ----------
  const off2 = [0, 1, 2, 3, 4, 5, 6].filter((d) => !D.c.workdays.includes(d));
  const soc = [ig && ['insta', 'Instagram', ig, `Instagram @${D.ig}`], tgc && ['send', 'Telegram', tgc, `${T('Telegram-канал')} @${D.tg}`]].filter(Boolean);
  const socIcons = soc.length ? soc : tg ? [['send', 'Telegram', tg]] : [];
  const call = D.phone ? `<section class="band deep call" id="contacts" aria-labelledby="h-call"><div class="wrap call-in">
    <div class="call-txt">
      <p class="kicker">${T('Заказ по телефону')}</p>
      <h2 id="h-call">${T('Позвоните — оформим заказ за вас')}</h2>
      <p class="lead">${T('Поможем выбрать рацион, запишем адрес и первый день доставки, ответим на вопросы. Неудобно говорить — напишите в Telegram.')}</p>
    </div>
    <div class="call-card">
      <span class="call-ic">${ic('phone')}</span>
      <a class="call-num" href="${tel}">${esc(D.phone)}</a>
      <div class="acts"><a class="btn lime lg" href="${tel}">${ic('phone')}${T('Позвонить')}</a><a class="btn ghost-l lg" href="${tg}" target="_blank" rel="noopener">${ic('send')}${T('Написать в Telegram')}</a></div>
      <p class="call-alt">${T('Или оформите сами в личном кабинете')}: <a href="${order()}">${T('Заказать питание')}</a></p>
    </div>
  </div></section>` : '';
  const end = `<footer class="foot" ${D.phone ? '' : 'id="contacts" '}aria-label="${T('Контакты')}"><div class="wrap">
    <div class="fcols">
      <div class="fbrand">
        <a class="brand" href="${PATH[lang]}" aria-label="Ritmo">${MARK}<span class="wm">ritmo<b>.</b></span></a>
        <p>${T('Правильное питание с доставкой в Намангане')}</p>
        ${socIcons.length ? `<div class="soc">${socIcons.map(([i, n, h]) => `<a href="${h}" target="_blank" rel="noopener" aria-label="${n}" title="${n}">${ic(i)}</a>`).join('')}</div>` : ''}
      </div>
      <nav class="fcol" aria-label="${T('Разделы')}"><h3>${T('Разделы')}</h3><ul>${nav.map(([h, n]) => `<li><a href="${h}">${T(n)}</a></li>`).join('')}</ul></nav>
      <div class="fcol"><h3>${T('Клиентам')}</h3><ul>
        <li><a href="${order()}">${T('Заказать питание')}</a></li>
        ${D.phone ? `<li><a href="${tel}">${T('Заказать по звонку')}</a></li>` : ''}
        <li><a href="${login}">${T('Войти в кабинет')}</a></li>
        <li><a href="#pick">${T('Подобрать рацион')}</a></li>
      </ul></div>
      <div class="fcol fcon"><h3>${T('Контакты')}</h3><ul>
        ${D.phone ? `<li><a class="fphone" href="${tel}">${esc(D.phone)}</a></li>` : ''}
        ${tg ? `<li><a href="${tg}" target="_blank" rel="noopener">${ic('send', 's')}<span>${T('Написать в Telegram')}</span></a></li>` : ''}
        ${soc.map(([i, n, h, t]) => `<li><a href="${h}" target="_blank" rel="noopener">${ic(i, 's')}<span>${esc(t)}</span></a></li>`).join('')}
        <li>${ic('pin', 's')}<span>${T('Наманган, доставка до двери')}</span></li>
        <li>${ic('clock', 's')}<span>${T('Привозим с 19:00 до 22:00')}${off2.length ? `. ${T('Выходной')}: ${esc(off2.map(wdl).join(', '))}` : ''}</span></li>
      </ul></div>
    </div>
    <div class="fbar">
      <span>© ${time.today().slice(0, 4)} Ritmo · ${T('Наманган')}</span>
      <span class="sp"></span>
      <a href="${PRIV[lang]}">${T('Политика конфиденциальности')}</a>
    </div>
  </div></footer>`;

  // ---------- документ ----------
  const title = I.tr('Ritmo: правильное питание с доставкой в Намангане', lang);
  const desc = I.tr(`Готовые рационы от ${nf(D.kcalMin)} до ${nf(D.kcalMax)} ккал: меню на 14 дней, доставка по Намангану вечером накануне. От ${nf(D.minDay)} сум в день.`, lang);
  const url = site + (lang === 'ru' ? '/' : PATH[lang]);
  // данные для поиска (schema.org): сайт, компания и кухня. Название и другие написания — чтобы по «Ritmo»,
  // «Ритмо» и «ritmo-food.uz» находился этот сайт; Instagram и Telegram — те же, что в подвале.
  const sameAs = [ig, tgc].filter(Boolean), alias = ALIASES;
  const logo = { '@type': 'ImageObject', url: site + '/icon-512.png', width: 512, height: 512 };
  const tel1 = D.phone ? { telephone: D.phone.replace(/\s/g, '') } : {};
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': site + '/#website', url: site + '/', name: 'Ritmo', alternateName: alias, inLanguage: LANGS, publisher: { '@id': site + '/#org' } },
      { '@type': 'Organization', '@id': site + '/#org', name: 'Ritmo', alternateName: alias, url: site + '/', logo, ...tel1, ...(sameAs.length ? { sameAs } : {}) },
      {
        '@type': 'FoodEstablishment', '@id': site + '/#kitchen', name: 'Ritmo', alternateName: alias, url, description: desc, servesCuisine: I.tr('Правильное питание', lang),
        areaServed: { '@type': 'City', name: lang === 'ru' ? 'Наманган' : 'Namangan' }, address: { '@type': 'PostalAddress', addressLocality: lang === 'ru' ? 'Наманган' : 'Namangan', addressRegion: lang === 'ru' ? 'Наманганская область' : 'Namangan Region', addressCountry: 'UZ' },
        ...tel1, image: site + asset('/site/img/hero-1000.webp'), logo, ...(sameAs.length ? { sameAs } : {}), parentOrganization: { '@id': site + '/#org' },
        priceRange: `${Math.min(...D.all.map((p) => p.day))}–${Math.max(...D.all.map((p) => p.day))} UZS`,
        makesOffer: D.all.map((p) => ({ '@type': 'Offer', name: p.name, price: p.day, priceCurrency: 'UZS' })),
      },
    ],
  };
  // подтверждение владения для Google Search Console, Яндекс Вебмастера и Bing (код — в переменных Railway)
  const verify = [['google-site-verification', process.env.PP_GOOGLE_VERIFY], ['yandex-verification', process.env.PP_YANDEX_VERIFY], ['msvalidate.01', process.env.PP_BING_VERIFY]]
    .flatMap(([n, v]) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => `<meta name="${n}" content="${esc(x)}">`)).join('');
  return `<!doctype html>
<html lang="${lang}" data-type="product">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="page-type" content="product"><meta name="site-kind" content="other">
  <meta name="theme-color" content="#0c1410">
  <link rel="canonical" href="${url}">
  ${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${site}${PATH[l]}">`).join('\n  ')}
  <link rel="alternate" hreflang="x-default" href="${site}/">
  <meta property="og:type" content="website"><meta property="og:site_name" content="Ritmo"><meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:locale" content="${OG_LOCALE[lang]}">
  <meta property="og:image" content="${site}${asset('/site/img/hero-1000.webp')}"><meta property="og:image:width" content="1000"><meta property="og:image:height" content="750">
  <link rel="icon" href="${asset('/favicon.svg')}" type="image/svg+xml"><link rel="icon" href="${asset('/favicon.png')}" type="image/png" sizes="64x64">
  <link rel="icon" href="${asset('/icon-192.png')}" type="image/png" sizes="192x192">
  <link rel="apple-touch-icon" href="${asset('/apple-touch-icon.png')}">${verify ? '\n  ' + verify : ''}
  <link rel="preload" href="${asset('/fonts/unbounded-cyrillic-800-normal.woff2')}" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${asset('/site/site.css')}">
  <script src="${asset('/splash.js')}"></script>
  <script src="${asset('/tap.js')}" defer></script>
  <script src="${asset('/activity.js')}" defer></script>
  <script src="${asset('/site/site.js')}" defer></script>
  <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
</head>
<body>
${splash}
<a class="skip" href="#main">${T('К содержанию')}</a>
${head}
<main id="main">
${hero}
${plans}
${how}
${cab}
${pickSec}
${faqSec}
${call}
</main>
${end}
</body>
</html>
`;
}

/** Политика конфиденциальности: та же шапка-логотип и стили сайта, текст — server/privacy.js.
 *  На сайте — /privacy, /uz/privacy, /en/privacy; в кабинете — ritmo-app.uz/privacy?lang=… (home — куда ведёт логотип). */
function renderPrivacy(lang, { asset, site, home, langHref, splash = '' }) {
  const D = data();
  const PV = require('./privacy');
  const L = PV.TEXT[lang];
  const url = site + PRIV[lang];
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(L.title)} — Ritmo</title>
  <meta name="description" content="${esc(L.intro.slice(0, 155))}">
  <meta name="theme-color" content="#0c1410">
  <link rel="canonical" href="${url}">
  ${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${site}${PRIV[l]}">`).join('\n  ')}
  <link rel="icon" href="${asset('/favicon.svg')}" type="image/svg+xml"><link rel="icon" href="${asset('/favicon.png')}" type="image/png" sizes="64x64">
  <link rel="apple-touch-icon" href="${asset('/apple-touch-icon.png')}">
  <link rel="stylesheet" href="${asset('/site/site.css')}">
  <script src="${asset('/splash.js')}"></script>
  <script src="${asset('/tap.js')}" defer></script>
  <script src="${asset('/site/site.js')}" defer></script>
</head>
<body class="docpage">
${splash}
<header class="top"><div class="wrap top-in">
  <a class="brand" href="${home}" aria-label="Ritmo">${MARK}<span class="wm">ritmo<b>.</b></span></a>
  <span class="sp"></span>
  ${langPicker(lang, langHref)}
</div></header>
<main id="main" class="wrap doc">
${PV.body(lang, { legal: D.c.legal || {}, phone: D.phone })}
<p class="back"><a class="btn ghost" href="${home}">${esc(L.home)}</a></p>
</main>
<footer class="docfoot"><div class="wrap">© ${time.today().slice(0, 4)} Ritmo · ${esc(I.tr('Наманган', lang))}</div></footer>
</body>
</html>
`;
}

/** Ответ подбора: рекомендация с кнопкой заказа, ошибка или пустая подсказка. */
function pickResult(P, lang, order) {
  const T = (s) => esc(I.tr(s, lang));
  if (P.err) return `<div class="res err" tabindex="-1"><p>${T(P.err)}</p></div>`;
  const r = P.rec;
  if (!r) return `<div class="res idle"><p class="res-lbl">${T('Здесь появится рацион, который вам подходит')}</p><p class="mute">${T('Ответьте на три вопроса — покажем рацион и норму калорий.')}</p></div>`;
  return `<div class="res ok" tabindex="-1">
    <p class="res-lbl">${ic('check')}${T('Вам подходит')}</p>
    <p class="res-name">${esc(r.name)}</p>
    <p class="res-kcal"><b>${T(`~${nf(r.kcal)} ккал`)}</b>${r.precise ? ` · ${T(`ваша норма ~${nf(r.target)} ккал`)}` : ''}</p>
    <p>${T(r.why)}</p>${(r.how || []).length ? `<ul class="res-how">${r.how.map((l) => `<li>${T(l)}</li>`).join('')}</ul>` : ''}${(r.warn || []).map((w) => `<p class="warn">${T(w)}</p>`).join('')}
    <a class="btn pri lg" href="${order(r.k)}">${T('Заказать питание')}${ic('arrow')}</a>
  </div>`;
}

// ================= IndexNow =================
// Яндекс и Bing узнают о новом сайте и его изменениях сразу, не дожидаясь обхода. Ключ по правилам IndexNow
// открытый: он лежит файлом на самом сайте (/<ключ>.txt) и только подтверждает, что пинг пришёл от владельца.
function indexNowKey() {
  const host = String(process.env.PP_SITE_HOST || '').toLowerCase();
  if (process.env.PP_INDEXNOW_KEY) return String(process.env.PP_INDEXNOW_KEY);
  return host ? require('crypto').createHash('sha256').update('ritmo-indexnow:' + host).digest('hex').slice(0, 32) : '';
}
/** Сообщить поисковикам о страницах сайта: один раз на версию программы и не чаще раза в сутки. */
async function indexNowPing(version, log = () => {}, { force = false, fetchFn = fetch } = {}) {
  const host = String(process.env.PP_SITE_HOST || '').toLowerCase();
  if (!host || process.env.PP_INDEXNOW === '0' || (!force && process.env.NODE_ENV !== 'production')) return null;
  const db = require('./db');
  const last = JSON.parse(db.getMeta('indexnow') || '{}');
  if (!force && (last.v === version || (last.at && Date.now() - Date.parse(last.at) < 864e5))) return null;
  const key = indexNowKey();
  const body = { host, key, keyLocation: `https://${host}/${key}.txt`, urlList: LANGS.map((l) => `https://${host}${PATH[l]}`) };
  const r = await fetchFn('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  db.setMeta('indexnow', JSON.stringify({ v: version, at: new Date().toISOString(), status: r.status }));
  log(`IndexNow: ${r.status} (${body.urlList.length} страниц)`);
  return r.status;
}

// ================= запросы к сайту =================
/** Хост сайта: PP_SITE_HOST (ritmo-food.uz) и www. Остальное — программа. */
function hostOf(req) {
  const site = String(process.env.PP_SITE_HOST || '').toLowerCase();
  const h = String(req.headers.host || '').toLowerCase();
  if (!site || !h) return null;
  if (h === site) return 'site';
  if (h === 'www.' + site) return 'www';
  return null;
}
const STATIC = /^\/(site\/.+|fonts\/.+|tap\.js|splash\.js|activity\.js|favicon\.(svg|png|ico)|apple-touch-icon\.png|icon-(192|512)\.png)$/;
/** Обработать запрос к сайту. Возвращает false, если запрос нужно отдать программе (проверка здоровья). */
function handle(req, res, { pathname, url, secure, asset, serveStatic, sendJson, splash = '' }) {
  const site = String(process.env.PP_SITE_HOST).toLowerCase();
  const proto = secure || process.env.NODE_ENV === 'production' ? 'https' : 'http';
  const kind = hostOf(req);
  if (pathname === '/api/health') return false;
  if (kind === 'www' || (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] === 'http')) {
    res.writeHead(301, { Location: `https://${site}${req.url}` }); res.end(); return true;
  }
  const canon = process.env.PP_CANONICAL_HOST;
  const app = process.env.PP_SITE_APP || `https://${canon || 'ritmo-app.uz'}`;
  const origin = `${proto}://${site}`;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return true; }
  const q = Object.fromEntries(url.searchParams);
  if (url.searchParams.getAll('sp').length > 1) q.sp = url.searchParams.getAll('sp'); // несколько видов спорта
  if (pathname === '/api/site/pick') {
    const lang = LANGS.includes(q.lang) ? q.lang : 'ru';
    const order = (k) => `${app}/?${k ? `plan=${encodeURIComponent(k)}` : 'buy=1'}&lang=${lang}`;
    const P = pick(q);
    sendJson(res, 200, { ok: !P.err && !!P.rec, plan: P.rec ? P.rec.k : null, html: pickResult(P, lang, order) });
    return true;
  }
  const page = { '/': 'ru', '/index.html': 'ru', '/ru': 'ru', '/ru/': 'ru', '/uz': 'uz', '/uz/': 'uz', '/en': 'en', '/en/': 'en' }[pathname];
  if (page) {
    if (pathname.endsWith('/') && pathname !== '/') { res.writeHead(301, { Location: PATH[page] + url.search }); res.end(); return true; }
    if (pathname === '/ru' || pathname === '/index.html') { res.writeHead(301, { Location: '/' + url.search }); res.end(); return true; }
    const html = render(page, { asset, app, site: origin, q, splash });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Language': page, Vary: 'Accept-Encoding' });
    res.end(req.method === 'HEAD' ? undefined : html);
    return true;
  }
  const priv = { '/privacy': 'ru', '/uz/privacy': 'uz', '/en/privacy': 'en' }[pathname];
  if (priv) {
    const html = renderPrivacy(priv, { asset, site: origin, home: PATH[priv], langHref: (l) => PRIV[l], splash });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Language': priv, Vary: 'Accept-Encoding' });
    res.end(req.method === 'HEAD' ? undefined : html);
    return true;
  }
  if (pathname === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.end(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`); return true;
  }
  if (pathname === '/sitemap.xml') {
    const alt = LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${origin}${PATH[l]}"/>`).join('');
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    const altp = LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${origin}${PRIV[l]}"/>`).join('');
    res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${LANGS.map((l) => `<url><loc>${origin}${PATH[l]}</loc>${alt}</url>`).join('\n')}\n${LANGS.map((l) => `<url><loc>${origin}${PRIV[l]}</loc>${altp}</url>`).join('\n')}\n</urlset>\n`);
    return true;
  }
  if (pathname === `/${indexNowKey()}.txt`) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    res.end(indexNowKey()); return true;
  }
  if (STATIC.test(pathname)) { serveStatic(req, res, pathname, { strict: true }); return true; }
  // кабинет и программа живут на своём адресе
  if (pathname === '/my' || pathname.startsWith('/my/')) { const rest = req.url.replace(/^\/my/, ''); res.writeHead(301, { Location: app + (rest.startsWith('/') ? rest : '/' + rest) }); res.end(); return true; }
  if (pathname === '/staff') { res.writeHead(301, { Location: app + '/staff' }); res.end(); return true; }
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ritmo — страница не найдена</title><link rel="stylesheet" href="${asset('/site/site.css')}"><body class="nf"><main class="wrap"><p class="wm">ritmo<b>.</b></p><h1>Страница не найдена</h1><p><a class="btn pri" href="/">На главную</a></p></main></body></html>`);
  return true;
}

module.exports = { hostOf, handle, render, renderPrivacy, pick, data, menuIdx, indexNowKey, indexNowPing, LANGS, PATH, PRIV };

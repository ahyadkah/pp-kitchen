// Ritmo: интерфейс. Все данные приходят с сервера (/api/state); расчёты кухни, доставки и денег — здесь.
'use strict';
(() => {
/* ================= утилиты ================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NB = ' ';
const pad = (n) => String(n).padStart(2, '0');
const DAY = 86400000;
const addD = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const wd = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
/* Языки: программа пишет по-русски, public/i18n.js переводит экран на лету (узбекский, кириллица, английский). */
const I18 = window.RtI18n || { LANGS: { ru: 'Русский' }, lang: 'ru', ready: () => Promise.resolve(), set() {}, tr: (s) => s };
const langBar = () => (Object.keys(I18.LANGS).length > 1 ? `<div class="langs" role="group" aria-label="Язык">${Object.entries(I18.LANGS).map(([k, n]) => `<button type="button" class="btn sm${k === I18.lang ? ' on' : ''}" data-act="lang" data-l="${k}" data-raw lang="${k === 'uzc' ? 'uz-Cyrl' : k}">${esc(n)}</button>`).join('')}</div>` : '');
const WDV = ['в воскресенье', 'в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу'];
const WDS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const W7 = [1, 2, 3, 4, 5, 6, 0];
const WDF = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const MONS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONN = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const dd = (d) => +d.slice(8, 10);
const mm = (d) => +d.slice(5, 7) - 1;
const fd = (d) => `${dd(d)} ${MON[mm(d)]}, ${WD[wd(d)]}`;
const fds = (d) => `${dd(d)} ${MONS[mm(d)]}`;
const fdl = (d) => `${dd(d)} ${MON[mm(d)]}`;
const nf = (n) => { const v = Math.round(+n || 0); return (v < 0 ? '−' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, NB); };
const money = (n) => `<span class="nw">${nf(n)}${NB}сум</span>`;
const mln = (n) => `<span class="nw">${(n < 0 ? '−' : '') + (Math.abs(n) / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}${NB}млн</span>`;
const amt = (n) => (Math.abs(n) < 1e6 ? money(n) : mln(n));
const bigAmt = (n) => { const a = Math.abs(n), sg = n < 0 ? '−' : ''; return a >= 1e6 ? `${sg}${(a / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}<small> млн</small>` : a >= 1e4 ? `${sg}${Math.round(a / 1000)}<small> тыс</small>` : `${nf(n)}<small> сум</small>`; };
const kamt = (n) => (Math.abs(n) >= 1e6 ? mln(n) : Math.abs(n) >= 1e4 ? `<span class="nw">${(n < 0 ? '−' : '') + Math.round(Math.abs(n) / 1000)}${NB}тыс</span>` : money(n));
const plural = (n, a, b, c) => { const m = Math.abs(n) % 100, k = m % 10; return m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c; };
const sum = (a, f) => a.reduce((s, x) => s + (+f(x) || 0), 0);
const num = (v) => +String(v ?? '').replace(/[^\d-]/g, '') || 0;
const llv = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : +v);
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
const telHref = (p) => 'tel:' + String(p || '').replace(/[^+\d]/g, '');
const tgHref = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '998' + d; return 'https://t.me/+' + d; };
/** Поиск клиента: имя и адрес — по тексту, номер — по цифрам, с пробелами и без («0001» находит «+998 88 845 00 01»). */
function qHit(q, text, phone) {
  if (!q) return true;
  if (String(text || '').toLowerCase().includes(q)) return true;
  const d = q.replace(/\D/g, '');
  return d.length >= 2 && /^[\d\s+()-]+$/.test(q) && String(phone || '').replace(/\D/g, '').includes(d);
}
const mapHref = (a) => 'https://yandex.uz/maps/?text=' + encodeURIComponent('Наманган, ' + a);
const hasGeo = (o) => !!o && o.lat != null && o.lng != null && o.lat !== '' && o.lng !== '';
const llStr = (o) => `${(+o.lat).toFixed(5)}, ${(+o.lng).toFixed(5)}`;
const yRoute = (o) => `https://yandex.uz/maps/?rtext=~${+o.lat},${+o.lng}&rtt=auto`;
const yPoint = (o) => `https://yandex.uz/maps/?pt=${+o.lng},${+o.lat}&z=17&l=map`;
const gPoint = (o) => `https://www.google.com/maps/search/?api=1&query=${+o.lat},${+o.lng}`;
/** Маршрут в Яндекс Картах по точкам в том порядке, как в списке доставки (его считает public/route.js); начало — где сейчас курьер. */
function routeAll(pts) {
  return 'https://yandex.uz/maps/?rtext=' + pts.map((p) => `~${+p.lat},${+p.lng}`).join('') + '&rtt=auto';
}

/* ================= иконки ================= */
const P = {
  today: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  clients: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7"/><path d="M18 14.7c2 .7 3.2 2.5 3.6 5.3"/>',
  kitchen: '<path d="M4 10h16v5a5 5 0 01-5 5H9a5 5 0 01-5-5z"/><path d="M2 10h20"/><path d="M9 6.5c0-1.2 1-1.6 1-2.8M14 6.5c0-1.2 1-1.6 1-2.8"/>',
  delivery: '<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  subs: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8.5 15l2.4 2.4 4.6-4.6"/>',
  money: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M16 14.5h2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M2.5 12h3M18.5 12h3M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  down: '<path d="M7 10l5 5 5-5"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 004 0"/>',
  more: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  logout: '<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
  send: '<path d="M21 3L3 10.5l7 2.5 2.5 7z"/><path d="M10 13l11-10"/>',
  download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  moon: '<path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  arrow: '<path d="M7 17L17 7"/><path d="M9 7h8v8"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  route: '<circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="5" r="2.2"/><path d="M8.2 19H16a3.5 3.5 0 000-7H8a3.5 3.5 0 010-7h7.8"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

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
    e.code = data && data.error && data.error.code; e.status = r.status;
    throw e;
  }
  return data;
}

/* ================= состояние ================= */
const S = {
  me: null, data: null, rev: -1, build: document.querySelector('meta[name=pp-build]')?.content || '',
  date: null, view: 'today', clients: new Map(), subs: new Map(), orders: new Map(), dlv: new Map(), marks: new Set(), pool: new Map(),
  pays: [], exps: [], notes: [], ui: { q: '', cf: 'all', kdays: 3, month: null }, dirty: false, tif: false, newVersion: false, offline: false,
};
const C = () => S.data.cfg;
const isOwner = () => S.me && S.me.role === 'owner';
/** Курьер и повар отмечают только сегодняшнюю работу; другие дни меняет владелец. */
const canMarkOn = (D) => isOwner() || D === S.data.today;
const lockNote = (D) => (canMarkOn(D) ? '' : `<div class="warnbox">Отметки за ${esc(fdl(D))} меняет только владелец. Свои отметки вы ставите на сегодняшней странице.</div>`);
function index(d) {
  S.data = d; S.rev = d.rev;
  S.clients = new Map(d.clients.map((c) => [c.id, c]));
  S.subs = new Map(d.subs.map((s) => [s.id, s]));
  S.orders = new Map(d.orders.map((o) => [o.id, o]));
  S.dlv = new Map((d.deliveries || []).map((x) => [`${x.date}|${x.kind}|${x.ref_id}`, x]));
  S.marks = new Set((d.marks || []).map((x) => `${x.date}|${x.type}|${x.key}`));
  S.pool = new Map();
  for (const p of d.pool) { if (!S.pool.has(p.date)) S.pool.set(p.date, {}); S.pool.get(p.date)[p.item] = p; }
  S.pays = (d.payments || []).filter((p) => !p.cancelled_at);
  S.exps = (d.expenses || []).filter((e) => !e.cancelled_at);
  S.expAll = d.expAll || null; // 2.2.0: расходы за всю историю (итоги считает сервер)
  S.notes = d.notes || [];
  S.rems = d.reminders || [];
  idxCache.clear(); daysCache.clear();
  if (!S.date) S.date = d.today;
  if (!S.ui.month) S.ui.month = d.today.slice(0, 7);
}
/** Сборка — «коммит-хэш файлов»; перезагрузка нужна, только если изменились сами файлы программы, а не, например, README. */
const assetsOf = (b) => String(b).split('-').pop();
async function reload() {
  const d = await api('GET', '/api/state');
  index(d);
  if (d.build && S.build && assetsOf(d.build) !== assetsOf(S.build)) { S.newVersion = true; S.nextVersion = d.version; }
  // после обновления — один раз сказать, до какой версии обновились (первый вход ничего не показывает)
  if (d.version && !S.verChecked) {
    S.verChecked = true;
    try { const was = localStorage.getItem('pp-ver'); if (was !== d.version) { localStorage.setItem('pp-ver', d.version); if (was) S.updated = true; } } catch (_) { /* приватный режим */ }
  }
  render();
}

/* ================= календарь, кухня, доставка ================= */
/* Рационы готовятся по одному меню. n — название, s — коротко для узких колонок; skip — приёмы, которых нет; only — только эти приёмы;
   load — сколько полного рациона по загрузке кухни (для подсказки о найме). Множитель порции к Ritmo Balance — kOf(), из калорий в настройках. */
const PL = {
  mini: { n: 'Ritmo Start', s: 'Start', skip: ['Полдник'], full: 1, load: 1 },
  lite: { n: 'Ritmo Lite', s: 'Lite', skip: ['Полдник'], full: 1, load: 1 },
  bal: { n: 'Ritmo Balance', s: 'Balance', full: 1, load: 1 },
  bal2: { n: 'Ritmo Standard', s: 'Standard', full: 1, load: 1 },
  sport: { n: 'Ritmo Pro', s: 'Pro', full: 1, load: 1 },
  max: { n: 'Ritmo Max', s: 'Max', full: 1, load: 1 },
  mass: { n: 'Ritmo Ultra', s: 'Ultra', full: 1, load: 1 },
  // gone — сняты с продажи (1.57.0): не продаются и не настраиваются; оформленные раньше подписки дорабатывают как были
  ou: { n: 'Ritmo Duo', s: 'Duo', only: ['Обед', 'Ужин'], load: 0.6, gone: 1 },
  brk: { n: 'Ritmo Morning', s: 'Morning', only: ['Завтрак', 'Перекус'], load: 0.3, gone: 1 },
};
const PK = Object.keys(PL);
const PKS = PK.filter((k) => !PL[k].gone); // в продаже
const inPlan = (p, meal) => { const x = PL[p]; return x.only ? x.only.includes(meal) : !(x.skip || []).includes(meal); };
const kx = (k) => String(k).replace('.', ',');
/** Множитель порции к Ritmo Balance (Balance — ровно по техкартам). Считается из калорий в настройках:
    рацион без полдника добирает его калории остальными приёмами; Duo и Morning — порции Balance, только свои приёмы. */
function kOf(p) {
  const x = PL[p]; if (!x || x.only || p === 'bal') return 1;
  const K = C().kcal || {}, mk = (S.data && S.data.menu && S.data.menu.mealKcal) || {};
  const all = sum(MEALS, (m) => mk[m]), inc = sum(MEALS.filter((m) => inPlan(p, m)), (m) => mk[m]);
  const k = (+K[p] / +K.bal) * (all > 0 && inc > 0 ? all / inc : 1);
  return Number.isFinite(k) && k > 0 ? Math.round(k * 100) / 100 : 1;
}
/** Подсказка в настройках: сколько даёт техкарта и какие множители порций получились из калорий. */
function kcalHint() {
  const mk = (S.data && S.data.menu && S.data.menu.mealKcal) || {}, day = Math.round(sum(MEALS, (m) => mk[m]) / 10) * 10;
  const L = PK.filter((p) => p !== 'bal' && !PL[p].only).map((p) => `${PL[p].s} ×${kx(kOf(p))}${PL[p].skip ? ' (без полдника)' : ''}`);
  return `${PL.bal.n} готовится ровно по техкартам${day ? ` (~${nf(day)} ккал)` : ''}. Остальные порции кухня считает из калорий выше, после сохранения: ${L.join(', ')}. ${PL.ou.n} и ${PL.brk.n} — порции Balance, только свои приёмы. Рацион в карточке клиента подбирается из рационов на весь день.`;
}
const plCol = (p) => (kOf(p) === 1 ? PL[p].s : `${PL[p].s} ×${kx(kOf(p))}`);
/* Направления подписки — программы по цели. plans — подходящие рационы (первый — по умолчанию),
   calc — цель для расчёта калорий. Цена зависит только от рациона. */
const DIR = {
  lose: { n: 'Похудение', plans: ['mini', 'lite', 'bal'], calc: 'lose', d: 'Дефицит около 20% к норме, белок 1,6 г на кг, вес — раз в неделю.' },
  keep: { n: 'Поддержание', plans: ['bal', 'lite', 'bal2'], calc: 'keep', d: 'Калории по норме: правильное питание без подсчётов.' },
  gain: { n: 'Набор массы', plans: ['max', 'mass', 'sport'], calc: 'gain', d: 'Профицит около 12% к норме, белок 1,6 г на кг, вес — раз в неделю.' },
  sport: { n: 'Спорт', plans: ['sport', 'bal2', 'max'], calc: 'keep', d: 'Регулярные тренировки: калории по норме с учётом нагрузки, 5 приёмов, больше белка.' },
};
const DK = Object.keys(DIR);
const GOAL_PLAN = { mini: 'lose', lite: 'lose', bal: 'keep', bal2: 'keep', sport: 'sport', max: 'gain', mass: 'gain', ou: 'keep', brk: 'keep' };
const dirOf = (s) => (s && DIR[s.goal] ? s.goal : GOAL_PLAN[s && s.plan] || 'keep');
const subName = (s) => (DIR[dirOf(s)].n === PL[s.plan].n ? PL[s.plan].n : `${DIR[dirOf(s)].n} · ${PL[s.plan].n}`);
const backupOf = (meal) => (S.data.menu.backup || []).find((m) => m[0] === meal);
const MEALS = ['Завтрак', 'Перекус', 'Обед', 'Полдник', 'Ужин'];
const SRC = ['Ocean', 'Instagram', 'Telegram', 'Тренер (промокод)', 'Сарафанное радио', 'Офис', 'Uzum Tezkor', 'Другое'];
const METHODS = ['наличные', 'Click', 'Payme', 'Uzum', 'QR', 'перевод'];
const ECAT = ['Продукты', 'Упаковка', 'Аренда', 'Зарплата', 'Курьер (сдельно)', 'Коммуналка', 'Реклама', 'Тренерам (10%)', 'Оборудование', 'Прочее'];
// витрина в Ocean и разовые заказы убраны в 1.57.0; их прошлые продажи остаются в «Деньгах» за те месяцы
const POOLITEMS = [['snack', 'Перекус'], ['lunch', 'Ланч-бокс'], ['kids', 'Детский перекус']];
const HIRE = { A: [[10, 'повара-заготовщика'], [25, 'фасовщика-мойщика'], [35, 'курьера на оклад'], [55, 'второго повара']], B: [[12, 'помощника-фасовщика']] };
const isWork = (d) => C().workdays.includes(wd(d));
const idxCache = new Map();
function menuIdx(D) {
  const c = C(); const key = D + '|' + c.menuStart + '|' + c.workdays.join('');
  if (idxCache.has(key)) return idxCache.get(key);
  let n = 0;
  if (D >= c.menuStart) { for (let x = c.menuStart; x < D; x = addD(x, 1)) if (isWork(x)) n++; } else { for (let x = D; x < c.menuStart; x = addD(x, 1)) if (isWork(x)) n--; }
  if (!isWork(D)) n += 7; // воскресенье (у тех, кто ест и в него) — блюда из другой недели меню
  const r = ((n % 14) + 14) % 14; idxCache.set(key, r); return r;
}
function datesOf(E, R) {
  const r = (R || []).find((x) => x.eve === wd(E));
  if (!r) return [];
  return r.days.map((w) => { let d = addD(E, 1); for (let i = 0; i < 7 && wd(d) !== w; i++) d = addD(d, 1); return d; }).sort();
}
/** График для дня питания D: дни, которые по прежнему графику уже отвезли или везут сегодня, остаются при нём
    (cfg.dlvPast — как rulesOf на сервере). */
function rulesOf(D) { const c = C(); for (const p of c.dlvPast || []) if (D < p.until) return p.delivery || []; return c.delivery || []; }
/** Дни питания, которые везут вечером E (с учётом смены графика). */
function eveDates(E) {
  const c = C(), out = new Set();
  for (const R of [c.delivery || [], ...(c.dlvPast || []).map((p) => p.delivery || [])]) for (const d of datesOf(E, R)) if (rulesOf(d) === R) out.add(d);
  return [...out].sort();
}
/** Вечер, когда везут день питания D (как schedEveOf на сервере). Воскресенье — вместе со следующим рабочим днём, в субботу вечером. */
function deliveredOn(D) {
  const R = rulesOf(D);
  for (let i = 1; i <= 7; i++) { const E = addD(D, -i); if (datesOf(E, R).includes(D)) return E; }
  if (isWork(D)) return null;
  const n = nextWork(D), Rn = rulesOf(n);
  for (let i = 1; i <= 7; i++) { const E = addD(n, -i); if (datesOf(E, Rn).includes(n)) return E < D ? E : addD(D, -1); }
  return addD(D, -1);
}
/** День питания подписки: рабочий день кухни; воскресенье — только у подписок «с воскресеньями» (как eatsOn на сервере). */
const eatsOn = (s, d) => (wd(d) === 0 ? !!s.sun : isWork(d));
/** Вечер доставки дня питания подписки. Новую подписку на завтра, если её день по графику уже отвезли,
    везём в вечер оформления (s.fe — первая доставка, её считает сервер). */
function evOf(s, d) { const E = deliveredOn(d); return s.fe && d > s.fe && (!E || E < s.fe) ? s.fe : E; }
/** Ближайший рабочий день после D — первый день новой подписки по умолчанию. */
function nextWork(D) { let d = addD(D, 1); for (let i = 0; i < 7 && !isWork(d); i++) d = addD(d, 1); return d; }
function nextStart(from) { for (let i = 0; i < 14; i++) { const E = addD(from, i); const ds = eveDates(E); if (ds.length) return { E, D: ds[0] }; } return { E: from, D: addD(from, 1) }; }
const daysCache = new Map();
function eatDays(s) {
  const key = [s.start, s.days, (s.pauses || []).join(','), s.stop_at || '', C().workdays.join(''), s.sun ? 1 : 0].join('|');
  if (daysCache.has(key)) return daysCache.get(key);
  const out = []; let d = s.start, g = 0; const pz = new Set(s.pauses || []);
  while (d && out.length < s.days && g++ < 500) { if (s.stop_at && d >= s.stop_at) break; if (eatsOn(s, d) && !pz.has(d)) out.push(d); d = addD(d, 1); }
  daysCache.set(key, out); return out;
}
const live = () => [...S.subs.values()];
/** Дни питания подписки, которые едут в доставке вечера P. */
const bagDays = (s, P) => eatDays(s).filter((d) => evOf(s, d) === P);
function rationsOn(D) { const r = Object.fromEntries(PK.map((k) => [k, []])); for (const s of live()) if (r[s.plan] && eatDays(s).includes(D)) r[s.plan].push(s); return r; }
const rcount = (r) => sum(PK, (k) => r[k].length);
const rload = (r) => sum(PK, (k) => r[k].length * PL[k].load);
const rcnt = (r) => Object.fromEntries(PK.map((k) => [k, r[k].length]));
function subState(s, T) {
  const ds = eatDays(s); if (!ds.length) return { k: 'none', t: 'нет дней', left: 0 };
  const first = ds[0], last = ds[ds.length - 1], left = ds.filter((d) => d >= T).length;
  if (s.stop_at && s.stop_at <= T) return { k: 'end', t: 'остановлена', left: 0, first, last };
  if (last < T) return { k: 'end', t: 'завершена ' + fds(last), left: 0, first, last };
  if (first > T) return { k: 'soon', t: `с ${fds(first)}, ${ds.length} ${plural(ds.length, 'день', 'дня', 'дней')}`, left, first, last };
  return { k: 'on', t: `осталось ${left} ${plural(left, 'день', 'дня', 'дней')}, до ${fds(last)}`, left, first, last };
}
const clientSubs = (cid) => live().filter((s) => s.client_id === cid).sort((a, b) => b.start.localeCompare(a.start));
/** Пробные 2 дня — цена рациона ×2 со скидкой из настроек, до тысячи; подписка — по прайсу со скидкой за срок, до сотни. */
function subPrice(plan, days, trial) { const c = C(), p = +c.prices[plan] || 0; if (trial) return Math.round(p * 2 * (1 - (+c.trialPct || 0) / 100) / 1000) * 1000; const d = +(c.disc[String(days)] || 0); return Math.round(p * days * (1 - d / 100) / 100) * 100; }
const mealOf = (idx, name) => S.data.menu.days[idx].find((m) => m[0] === name);
function kitchenFor(P) {
  // что везём этим вечером: дни по графику и первые дни новых подписок, оформленных сегодня на завтра
  const bags = live().map((s) => [s, bagDays(s, P)]).filter(([, ds]) => ds.length);
  const dates = [...new Set([...eveDates(P), ...bags.flatMap(([, ds]) => ds)])].sort(), blocks = [];
  for (const D of dates) {
    const r = Object.fromEntries(PK.map((k) => [k, []]));
    for (const [s, ds] of bags) if (r[s.plan] && ds.includes(D)) r[s.plan].push(s);
    const idx = menuIdx(D), all = PK.flatMap((p) => r[p]), meals = [];
    const kp = Object.fromEntries(PK.map((p) => [p, kOf(p)]));
    const sw = (s) => (S.clients.get(s.client_id) || {}).swaps || [];
    for (const [meal, dish, ing] of S.data.menu.days[idx]) {
      // нелюбимое блюдо уходит из основной строки в строку запасного блюда того же приёма
      const key = meal + '|' + dish, bm = backupOf(meal), n = {}, z = {}; let eq = 0, zeq = 0;
      for (const p of PK) {
        n[p] = 0; z[p] = 0; if (!inPlan(p, meal)) continue;
        for (const s of r[p]) { if (bm && sw(s).includes(key)) { z[p]++; zeq += kp[p]; } else { n[p]++; eq += kp[p]; } }
      }
      if (eq > 0) meals.push({ meal, dish, ing, n, eq, key: D + '|' + meal });
      if (zeq > 0) meals.push({ meal, dish: bm[1], ing: bm[2], n: z, eq: zeq, zam: dish, key: D + '|' + meal + '|zam' });
    }
    const dayKeys = new Set(S.data.menu.days[idx].map(([m, d]) => m + '|' + d));
    const excl = all.map((s) => {
      const c = S.clients.get(s.client_id) || {};
      const zam = (c.swaps || []).filter((k) => dayKeys.has(k) && inPlan(s.plan, k.split('|')[0]) && backupOf(k.split('|')[0])).map((k) => k.split('|')[0].toLowerCase());
      return c.excl || zam.length ? { name: c.name, plan: PL[s.plan].n, excl: c.excl || '', zam } : null;
    }).filter(Boolean);
    blocks.push({ D, r, idx, meals, excl, used: PK.filter((p) => r[p].length) });
  }
  return { dates, blocks };
}
function ingFor(P, n) {
  const tot = {}; let day = P, done = 0, g = 0;
  while (done < n && g++ < 21) {
    if (isWork(day)) {
      const k = kitchenFor(day);
      for (const b of k.blocks) for (const m of b.meals) for (const [i, gr] of m.ing) tot[i] = (tot[i] || 0) + gr * m.eq;
      done++;
    }
    day = addD(day, 1);
  }
  const pr = S.data.menu.prices;
  return Object.entries(tot).filter(([, g2]) => g2 > 0).map(([name, g2]) => ({ name, kg: g2 * 1.05 / 1000, price: pr[name] || 0 })).sort((a, b) => b.kg * b.price - a.kg * a.price);
}
const dishCost = (ing) => sum(ing, ([n, g]) => g / 1000 * (S.data.menu.prices[n] || 0));
const skey = (v) => String(v).replace(/[^\p{L}\p{N}]+/gu, '_');
function courierFor(P) {
  const items = [];
  for (const s of live()) { const ds = bagDays(s, P); if (!ds.length) continue; items.push({ s, c: S.clients.get(s.client_id) || {}, ds }); }
  const dates = [...new Set([...eveDates(P), ...items.flatMap((x) => x.ds)])].sort();
  items.sort((a, b) => (a.c.district || '').localeCompare(b.c.district || '', 'ru') || (a.c.addr || '').localeCompare(b.c.addr || '', 'ru'));
  // порядок объезда: от точки кухни к ближайшему адресу и дальше (public/route.js); номера на карточках и наклейках — по нему
  return { dates, items: window.RtRoute ? window.RtRoute.order(items, C().kitchen, (x) => x.c, (x) => x.c.district) : items };
}
const dget = (date, kind, ref) => S.dlv.get(`${date}|${kind}|${ref}`) || {};
const inRamadan = (T) => T >= '2027-02-08' && T <= '2027-03-09';

/* ================= деньги ================= */
const poolRev = (rec) => sum(POOLITEMS, ([k]) => ((rec || {})[k]?.sold || 0) * (C().prices[k] || 0));
function monthMoney(M) {
  const pays = S.pays.filter((p) => p.date.startsWith(M));
  const exps = S.exps.filter((e) => e.date.startsWith(M));
  const pools = [...S.pool.entries()].filter(([d]) => d.startsWith(M));
  const payIn = sum(pays, (p) => p.amount), pr = sum(pools, ([, r]) => poolRev(r));
  const oceanOrders = sum([...S.orders.values()].filter((o) => o.channel === 'ocean' && o.date.startsWith(M)), (o) => o.total);
  const rev = payIn + pr, c = C(), comm = (pr + oceanOrders) * c.poolPct / 100;
  const y = M.slice(0, 4); let before = 0;
  for (let m = 1; m < +M.slice(5, 7); m++) { const MM = y + '-' + pad(m); before += sum(S.pays.filter((p) => p.date.startsWith(MM)), (p) => p.amount) + sum([...S.pool.entries()].filter(([d]) => d.startsWith(MM)), ([, r]) => poolRev(r)); }
  const f = (x) => c.taxLow / 100 * Math.min(x, c.taxThr) + c.taxHigh / 100 * Math.max(0, x - c.taxThr);
  const tax = f(before + rev) - f(before), ex = sum(exps, (e) => e.amount);
  const byCat = {}; for (const e of exps) byCat[e.cat] = (byCat[e.cat] || 0) + e.amount;
  return { pays, exps, pr, rev, comm, tax, ex, byCat, profit: rev - ex - comm - tax, ytd: before + rev };
}
/** План на месяц — с сервера (TARGET в server/domain.js, тот же считает вечерняя сводка в Telegram). */
function target(M) { const y = +M.slice(0, 4), m = +M.slice(5, 7), T = S.data.target; if (y !== 2027 || !T) return null; const t = T[C().variant] || T.A; return { rev: t.rev[m - 1] * 1e6, profit: t.profit[m - 1] * 1e6 }; }
function debts() {
  const T = S.date, out = [];
  for (const s of live()) if (!s.paid && s.price > 0) { const st = subState(s, T); if (st.k !== 'end' || (st.last || '') >= addD(T, -30)) out.push({ kind: 'sub', id: s.id, who: (S.clients.get(s.client_id) || {}).name || '—', what: `${PL[s.plan].n}, ${s.days} дн.${s.collect ? ', курьеру наличными' : ''}`, amount: s.price, cid: s.client_id }); }
  return out;
}

/* ================= каркас ================= */
const NAV = {
  owner: [['today', 'Сегодня'], ['clients', 'Клиенты'], ['subs', 'Подписки'], ['kitchen', 'Кухня'], ['delivery', 'Доставка'], ['money', 'Деньги'], ['settings', 'Настройки']],
  cook: [['today', 'Сегодня'], ['kitchen', 'Кухня']],
  courier: [['today', 'Сегодня'], ['delivery', 'Доставка']],
};
const BOTTOM = { owner: ['today', 'clients', 'subs', 'money'], cook: ['today', 'kitchen'], courier: ['today', 'delivery'] };
const ROLE = { owner: 'владелец', cook: 'повар', courier: 'курьер' };
const navFor = () => NAV[S.me.role] || NAV.cook;
const DATED = ['today', 'kitchen', 'delivery'];
let lastKey = '';
/* Нажатие с первого раза: пока палец на экране и чуть после (iPhone досылает «клик» не сразу), экран не перерисовываем сам по себе
   (обновление с сервера, уход фокуса) — иначе кнопка под пальцем заменяется новой и нажатие теряется. Отложенное — сразу после. */
const TAP = { down: false, pend: false, at: 0, wait: false, t: null };
const tapBusy = () => TAP.down || (TAP.pend && Date.now() - TAP.at < 450);
const tapFlush = (ms) => { clearTimeout(TAP.t); TAP.t = setTimeout(() => { if (TAP.wait && !tapBusy()) { TAP.wait = false; render(); } }, ms); };
document.addEventListener('pointerdown', () => { TAP.down = true; clearTimeout(TAP.t); }, true);
document.addEventListener('pointerup', () => { TAP.down = false; TAP.pend = true; TAP.at = Date.now(); tapFlush(460); }, true);
document.addEventListener('pointercancel', () => { TAP.down = false; TAP.pend = false; tapFlush(0); }, true); // прокрутка — клика не будет
document.addEventListener('click', () => { TAP.pend = false; tapFlush(0); }, true); // нажатие дошло — дальше перерисовывать можно
function render(force) {
  const app = $('#app');
  if (!S.data) return;
  if (!force && tapBusy()) { TAP.wait = true; return; }
  TAP.wait = false;
  if (!$('.shell', app)) buildShell();
  const nav = navFor();
  if (!nav.some(([k]) => k === S.view)) S.view = nav[0][0];
  const title = (nav.find(([k]) => k === S.view) || [])[1] || '';
  const ac = alertCount();
  $('.nav').innerHTML = nav.map(([k, n]) => `<a href="#${k}"${k === S.view ? ' aria-current="page"' : ''}>${ic(k)}<span>${n}</span>${k === 'today' && ac ? `<span class="badge">${ac}</span>` : ''}</a>`).join('');
  // цифра на иконке приложения на телефоне (если установлено на экран «Домой» и браузер умеет)
  try { if (navigator.setAppBadge) { if (ac) navigator.setAppBadge(ac).catch(() => {}); else navigator.clearAppBadge().catch(() => {}); } } catch (_) { /* не поддерживается */ }
  const bk = BOTTOM[S.me.role] || BOTTOM.cook;
  $('.bottom').innerHTML = bk.map((k) => `<a href="#${k}"${k === S.view ? ' aria-current="page"' : ''}>${ic(k)}<span>${(nav.find((x) => x[0] === k) || [])[1]}</span></a>`).join('')
    + `<a href="#more" data-act="more"${bk.includes(S.view) ? '' : ' aria-current="page"'}>${ic('more')}<span>Ещё</span></a>`;
  $('.brand .wm').innerHTML = brandWm();
  const me = $('.me'); me.textContent = initials(S.me.name); me.setAttribute('aria-label', `${S.me.name}, ${ROLE[S.me.role]}: меню`);
  // шапка как в кабинете клиента: язык, колокольчик «нужно внимание» (владельцу: продления и опросы), кружок профиля
  const lc = $('.top .lsel .lc'); if (lc) lc.textContent = LCODE[I18.lang] || I18.lang.toUpperCase();
  const bell = $('.top .bell'), bb = bell && $('.badge', bell);
  if (bell) { const was = +bb.textContent || 0; bell.hidden = !isOwner(); bb.hidden = !ac; bb.textContent = ac; bell.setAttribute('aria-label', ac ? `Нужно внимание: ${ac}` : 'Нужно внимание'); if (ac > was && !bb.hidden && window.RtMotion) RtMotion.bump(bb); }
  document.title = `${title} · ${C().brand || 'Ritmo'}`;
  $('.subbar').hidden = !DATED.includes(S.view);
  $('.top .add').hidden = !isOwner();
  $('.datebar .d span').textContent = fds(S.date) + ', ' + WD[wd(S.date)];
  $('[data-act=dtoday]').classList.toggle('on', S.date === S.data.today);
  $('.datebar .d input').value = S.date;
  $('.fab').hidden = !isOwner();
  const up = $('.update');
  up.hidden = !(S.newVersion || S.offline || S.updated);
  up.className = 'update' + (S.offline ? ' offline' : '');
  up.innerHTML = S.offline ? 'Нет связи с сервером — показаны последние загруженные данные.'
    : S.newVersion ? `Вышла новая версия программы${S.nextVersion && S.nextVersion !== S.data.version ? ' — ' + esc(S.nextVersion) : ''}.<span class="sp"></span><button class="btn sm pri" data-act="reloadpage">Обновить</button>`
    : `Программа обновлена до версии ${esc(S.data.version)}.<span class="sp"></span><button class="btn sm" data-act="changelog">Что нового</button><button class="btn sm pri" data-act="updok">Понятно</button>`;
  // не перерисовываем экран, пока человек печатает
  const a = document.activeElement, view = $('.content');
  const typing = a && view.contains(a) && (!a.dataset.act || S.tif) && ((a.tagName === 'INPUT' && !['checkbox', 'button', 'submit', 'search'].includes(a.type)) || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
  const key = S.view + '|' + S.date;
  if (!force && (typing || S.dirty) && key === lastKey) return;
  if (DD.open) { if (!force) return; ddClose(); }
  const searchFocused = a && ['csearch', 'ssearch'].includes(a.id) ? a.id : null, pos = searchFocused ? a.selectionStart : null;
  lastKey = key; S.dirty = false;
  // замена разметки снимает фокус с поля поиска (focusout); без флага это запускало бы перерисовку по кругу
  S.painting = true;
  try {
    const html = (VIEWS[S.view] || VIEWS.today)();
    // поиск: поле ввода не пересоздаём — иначе на iPhone после каждой цифры прячется клавиатура; меняем всё вокруг него
    const tools = searchFocused && a.closest('.tools');
    if (tools && tools.parentElement === view && !keepTools(view, tools, html)) { view.innerHTML = html; }
    else if (!tools || tools.parentElement !== view) view.innerHTML = html;
    paint(view);
    if (searchFocused && document.activeElement !== a) { const el = $('#' + searchFocused); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) { /* поле без курсора */ } } }
  } finally { S.painting = false; }
}
/** Перерисовать экран, оставив на месте живую строку поиска (с фокусом и клавиатурой): новые узлы — до и после неё. */
function keepTools(view, tools, html) {
  const tpl = document.createElement('div'); tpl.innerHTML = html;
  const nt = [...tpl.children].find((x) => x.classList.contains('tools'));
  if (!nt) return false;
  const before = [], after = []; let seen = false;
  for (const n of [...tpl.childNodes]) { if (n === nt) { seen = true; continue; } (seen ? after : before).push(n); }
  while (tools.previousSibling) tools.previousSibling.remove();
  while (tools.nextSibling) tools.nextSibling.remove();
  tools.before(...before); tools.after(...after);
  const seg = $('.seg', tools), ns = $('.seg', nt); if (seg && ns && seg.innerHTML !== ns.innerHTML) seg.innerHTML = ns.innerHTML;
  return true;
}
/** CSP запрещает инлайн-стили: ширины полос выставляем из data-атрибутов. */
/** Типографика: тире не начинает строку — неразрывный пробел перед « — » в тексте экрана (поля ввода не трогаем). */
function dashes(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.data.includes(' —') && !n.parentElement.closest('textarea, script, style') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const list = []; let n; while ((n = w.nextNode())) list.push(n);
  for (const t of list) t.data = t.data.replace(/ —/g, '\u00a0—');
}
function paint(root) {
  dashes(root);
  for (const el of root.querySelectorAll('[data-w]')) el.style.width = Math.max(0, Math.min(100, +el.dataset.w)) + '%';
  for (const el of root.querySelectorAll('[data-h]')) el.style.height = Math.max(0, Math.min(100, +el.dataset.h)) + '%';
  for (const el of root.querySelectorAll('[data-n]')) el.style.setProperty('--n', el.dataset.n);
  ddEnhance(root);
  // блок «Активность» в «Данных для расчёта калорий»: строки видов спорта и сколько ккал (public/activity.js)
  if (window.RtAct) for (const ax of root.querySelectorAll('form [data-ax]')) RtAct.bind(ax, () => { const w = ax.closest('form').elements.weight_kg; return w ? w.value : ''; });
  for (const b of root.querySelectorAll('[data-geo]')) geoPaint(b);
  for (const c of root.querySelectorAll('.tbl.st td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; const t = c.closest('table'); c.dataset.l = (t.tHead && t.tHead.rows[0] && t.tHead.rows[0].cells[i] && t.tHead.rows[0].cells[i].textContent) || ''; }
}
function buildShell() {
  $('#app').innerHTML = `<div class="shell">
    <header class="top">
      <a class="brand" href="#today" aria-label="Ritmo — на главную"><span class="wm"></span></a>
      <nav class="nav" aria-label="Разделы"></nav>
      <span class="sp topsp"></span>
      <button class="btn pri add" data-act="quick">${ic('plus', 's')}<span class="lbl">Добавить</span></button>
      ${Object.keys(I18.LANGS).length > 1 ? `<button type="button" class="lsel" data-act="langmenu" aria-haspopup="listbox" aria-expanded="false" aria-label="Язык">${ic('globe')}<span class="lc" data-raw></span>${ic('down', 'dn')}</button>` : ''}
      <button type="button" class="iconbtn bell" data-act="alerts" aria-label="Нужно внимание" hidden>${ic('bell')}<span class="badge" hidden></span></button>
      <button class="me" data-act="more"></button>
    </header>
    <div class="subbar"><div class="datebar"><button class="iconbtn" data-act="dshift" data-n="-1" aria-label="Предыдущий день">${ic('left')}</button>
      <label class="d">${ic('cal', 's')}<span></span><input type="date" id="wdate" aria-label="Рабочая дата"></label>
      <button class="iconbtn" data-act="dshift" data-n="1" aria-label="Следующий день">${ic('right')}</button>
      <button class="btn sm" data-act="dtoday">Сегодня</button></div></div>
    <div class="update" hidden></div>
    <main class="content"></main>
    </div>
    <nav class="bottom" aria-label="Разделы"></nav>
    <button class="fab" data-act="quick" aria-label="Добавить">${ic('plus')}</button>
    <div class="sheet-wrap" id="sheet" hidden><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-title"><div id="sh-body"></div></div></div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>`;
}
/** Надпись бренда в стиле логотипа: «ritmo.» (своё название владельца — как написано). */
function brandWm() { const b = String(C().brand || 'Ritmo').trim(); return `${esc(/^ritmo$/i.test(b) ? 'ritmo' : b)}<b>.</b>`; }
function alertCount() {
  if (!isOwner()) return 0;
  const T = S.date; let n = 0;
  n += renewList(T).filter((x) => !x.wait && !x.done).length + weeklyList(T).filter((x) => !x.wait).length;
  n += debtList(T).filter((x) => x.over && !x.wait && x.kind === 'sub').length;
  n += eraseList().length;
  if (backupStale()) n++;
  for (const [k, v] of S.dlv) if (v.kind === 'ev' && v.cash > 0 && !v.cash_accepted && k.startsWith(T)) n++;
  return n;
}
let tt = 0;
function toast(t) { const el = $('#toast'); if (!el) return; el.classList.remove('act'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 2800); }
/** Сообщение с кнопкой, например «Вернуть» (1.65.0): держится ms, кнопку можно нажать, пока сообщение видно. */
function toastAct(t, label, fn, ms = 8000) {
  const el = $('#toast'); if (!el) return;
  const sp = document.createElement('span'), b = document.createElement('button');
  sp.textContent = t; b.type = 'button'; b.className = 'toast-b'; b.textContent = label;
  b.addEventListener('click', () => { clearTimeout(tt); el.classList.remove('show', 'act'); fn(); });
  el.replaceChildren(sp, b); el.classList.add('show', 'act');
  clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show', 'act'), ms);
}
/** Две колонки карточек: на компьютере рядом, на телефоне друг под другом. */
const cols = (L, R) => (!L.length && !R.length ? '' : !L.length || !R.length ? `<div class="stack">${[...L, ...R].join('')}</div>` : `<div class="cols"><div class="stack">${L.join('')}</div><div class="stack">${R.join('')}</div></div>`);
const card = (title, body, extra = '') => `<section class="card"><header><h2>${esc(title)}</h2>${extra}</header>${body}</section>`;

/* ================= напоминания: еженедельный опрос и продления ================= */
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const agoTxt = (n) => (n === 0 ? 'сегодня' : n === 1 ? 'вчера' : `${n} ${plural(n, 'день', 'дня', 'дней')} назад`);
function lastNote(cid) { let d = null; for (const n of S.notes) if (n.client_id === cid && (!d || n.date > d)) d = n.date; return d; }
function lastRem(cid, kinds, ref) { let d = null; for (const r of S.rems) if (r.client_id === cid && kinds.includes(r.kind) && (ref === undefined || r.ref_id === ref) && (!d || r.date > d)) d = r.date; return d; }
/** Кому пора спросить вес и самочувствие: подписка идёт, а последней записи в «Контактах и самочувствии» 7 дней и больше
    (или записей нет, а питается неделю). Кого спросили за последние 2 дня — внизу списка, ждём ответ. */
function weeklyList(T) {
  const out = [];
  for (const c of S.clients.values()) {
    const ss = clientSubs(c.id).filter((s) => !s.trial);
    const cur = ss.find((s) => subState(s, T).k === 'on'); if (!cur) continue;
    const first = ss.map((s) => eatDays(s)[0]).filter(Boolean).sort()[0];
    const last = lastNote(c.id), since = last || first; if (!since) continue;
    const ago = dayDiff(since, T); if (ago < 7) continue;
    const asked = lastRem(c.id, ['week']), fresh = asked && asked > (last || '') ? asked : null;
    out.push({ c, s: cur, last, ago, asked: fresh, wait: !!fresh && dayDiff(fresh, T) < 2 });
  }
  return out.sort((a, b) => a.wait - b.wait || b.ago - a.ago);
}
/** Кому напомнить о продлении: последняя подписка заканчивается в ближайшие 3 дня или закончилась за 14 дней, а новой нет.
    «Не продлевает» убирает клиента из списка до новой подписки. Кому напомнили за последние 2 дня — внизу списка. */
/** Бизнес-дата Ташкента для момента ISO (например, когда оформили подписку). */
const bizDay = (iso) => (iso ? new Date(Date.parse(iso) + 5 * 3600000).toISOString().slice(0, 10) : null);
const KEEP_DONE = 3; // сколько дней продлившие и отказавшиеся остаются в «Продлениях» с отметкой
/** Кому пора продлить: подписка кончается через 1–3 дня или кончилась за последние 2 недели. Продлившие (новая подписка
    оформлена за последние 3 дня) и отмеченные «не продлевает» остаются в списке ещё 3 дня внизу — done: 'renewed' | 'skip'. */
function renewList(T) {
  const out = [];
  for (const c of S.clients.values()) {
    const ss = clientSubs(c.id), s = ss[0]; if (!s) continue;
    const st = subState(s, T);
    let kind = null;
    if (st.k === 'on' && st.left <= (s.trial ? 1 : 3)) kind = s.trial ? 'trial' : 'soon';
    else if (st.k === 'end' && st.last && st.last >= addD(T, -14)) kind = s.trial ? 'trial' : 'ended';
    const text = kind === 'soon' ? `${PL[s.plan].n} · ${st.left === 1 ? 'последний день' : 'осталось ' + st.left + ' ' + plural(st.left, 'день', 'дня', 'дней') + ', до'} ${fds(st.last)}`
      : kind === 'ended' ? `${PL[s.plan].n} · ${s.stop_at ? 'остановлена' : 'закончилась'} ${fds(st.last)}`
      : st.k === 'on' ? `пробные дни до ${fds(st.last)}` : `пробовал ${fds(st.last)}`;
    if (kind) {
      const skip = lastRem(c.id, ['skip'], s.id);
      if (skip) { if (dayDiff(skip, T) < KEEP_DONE) out.push({ c, s, st, kind, text, done: 'skip', when: skip }); continue; }
      const r = lastRem(c.id, ['renew', 'trial'], s.id);
      out.push({ c, s, st, kind, text, rem: r, wait: !!r && dayDiff(r, T) < 2 });
      continue;
    }
    // продлил: новая подписка оформлена недавно, а прошлая в тот момент заканчивалась или недавно закончилась
    if (s.prev_id) continue; // смена рациона — это не продление
    const p = ss[1], made = bizDay(s.created_at);
    if (!p || !made || dayDiff(made, T) >= KEEP_DONE) continue;
    const lp = subState(p, T).last;
    if (!lp || lp < addD(made, -14) || lp > addD(made, p.trial ? 1 : 3)) continue;
    const t2 = `${PL[s.plan].n} · ${s.days} ${plural(s.days, 'день', 'дня', 'дней')}${st.first ? ' с ' + fds(st.first) : ''}`;
    out.push({ c, s, st, kind: p.trial ? 'trial' : 'soon', text: t2, done: 'renewed', when: made, wasTrial: p.trial });
  }
  const ord = { soon: 0, trial: 1, ended: 2 };
  return out.sort((a, b) => !!a.done - !!b.done || a.wait - b.wait || ord[a.kind] - ord[b.kind] || (a.kind === 'ended' ? b.st.last.localeCompare(a.st.last) : (a.st.last || '').localeCompare(b.st.last || '')));
}
const remPill = (d, T, verb = 'написали') => (d ? `<span class="pill info">${verb} ${d === T ? 'сегодня' : fds(d)}</span>` : '');
function renewRow(x, T) {
  const when = (d) => (d === T ? 'сегодня' : fds(d));
  if (x.done === 'renewed') return `<li class="done"><span class="sp"><span class="t">${esc(x.c.name)}</span> <span class="mute small">· ${esc(x.text)}</span> <span class="pill ok">${x.wasTrial ? 'оформил подписку' : 'продлил'} ${esc(when(x.when))}</span></span><span class="row nw"><button class="btn sm" data-act="openclient" data-id="${x.c.id}">Карточка</button></span></li>`;
  if (x.done === 'skip') return `<li class="done"><span class="sp"><span class="t">${esc(x.c.name)}</span> <span class="mute small">· ${esc(x.text)}</span> <span class="pill">не продлевает · ${esc(when(x.when))}</span></span><span class="row nw"><button class="btn sm" data-act="unskip" data-id="${x.c.id}">Вернуть</button></span></li>`;
  const mk = x.kind === 'trial' ? 'trial' : x.kind === 'ended' ? 'back' : 'renew';
  return `<li><span class="sp"><span class="t">${esc(x.c.name)}</span> <span class="mute small">· ${esc(x.text)}</span> ${remPill(x.rem, T)}</span><span class="row nw"><button class="btn sm" data-act="remind" data-k="${mk}" data-id="${x.s.id}">${ic('send', 's')}Напомнить</button><button class="btn sm pri" data-act="renew" data-id="${x.s.id}">${x.kind === 'trial' ? 'Подписка' : 'Продлить'}</button></span></li>`;
}
function weekRow(x, T) {
  return `<li><span class="sp"><span class="t">${esc(x.c.name)}</span> <span class="mute small">· ${x.last ? 'последняя запись ' + esc(agoTxt(x.ago)) : 'ещё не спрашивали'}</span> ${remPill(x.asked, T, 'спросили')}</span><span class="row nw"><button class="btn sm" data-act="askweek" data-id="${x.c.id}">${ic('send', 's')}Спросить</button><button class="btn sm pri" data-act="checkin" data-id="${x.c.id}">Записать</button></span></li>`;
}
/** Должники для «Сегодня»: неоплаченные подписки (те же, что «Должны клиенты» в «Деньгах»).
    Сверху — у кого питание уже идёт или закончилось без оплаты, потом — кто ещё не начал; кому напомнили за 2 дня — ниже,
    «курьер возьмёт наличными» — в самом низу: это не долг, деньги приедут с курьером. */
function debtList(T) {
  const out = [];
  for (const d of debts()) {
    const s = S.subs.get(d.id); if (!s) continue;
    const c = S.clients.get(s.client_id) || {}, st = subState(s, T), courier = s.collect > 0;
    const txt = `${PL[s.plan].n}, ${s.trial ? 'пробные дни' : `${s.days} ${plural(s.days, 'день', 'дня', 'дней')}`} · ${st.k === 'on' ? `питание идёт с ${fds(st.first)}` : st.k === 'end' ? `закончилась ${fds(st.last)}` : st.first ? `начнётся ${fds(st.first)}` : 'без дней питания'}`;
    const rem = courier ? null : lastRem(s.client_id, ['pay'], s.id);
    out.push({ ...d, s, c, st, courier, txt, rem, wait: !!rem && dayDiff(rem, T) < 2, over: !courier && (st.k === 'on' || st.k === 'end'), rank: courier ? 3 : st.k === 'on' || st.k === 'end' ? 0 : 1 });
  }
  return out.sort((a, b) => a.rank - b.rank || !!a.wait - !!b.wait || b.amount - a.amount);
}
function debtRow(x, T) {
  const amt = `<b class="num">${money(x.amount)}</b>`;
  if (x.courier) return `<li><span class="sp"><span class="t">${esc(x.c.name || '—')}</span> <span class="mute small">· ${esc(x.txt)}</span> <span class="pill">курьер возьмёт наличными</span></span><span class="row nw">${amt}<button class="btn sm" data-act="openclient" data-id="${x.s.client_id}">Карточка</button></span></li>`;
  return `<li><span class="sp"><span class="t">${esc(x.c.name || '—')}</span> <span class="mute small">· ${esc(x.txt)}</span> ${remPill(x.rem, T)}</span><span class="row nw">${amt}<button class="btn sm" data-act="paynote" data-id="${x.id}">${ic('send', 's')}Напомнить</button><button class="btn sm pri" data-act="subpay" data-id="${x.id}">Оплачено</button></span></li>`;
}
/** Копия базы у владельца: все копии на сервере лежат на том же диске, что и база, — раз в неделю напоминаем скачать себе. */
const backupDays = () => (S.data && S.data.backupDl ? Math.floor((Date.now() - Date.parse(S.data.backupDl)) / 864e5) : null);
const backupStale = () => isOwner() && !!S.data && (backupDays() === null || backupDays() >= 7);
function backupTile() {
  if (!backupStale()) return '';
  const d = backupDays();
  return `<div class="tile s2 rem" data-t="backup"><div class="row"><span class="lbl sp">Копия базы у вас</span><a class="btn sm" href="/api/system/backup-latest" download data-bkdl>${ic('download', 's')}Скачать</a></div>
    <p class="small mute">${d === null ? 'Вы ещё ни разу не скачивали копию базы.' : `Последний раз скачивали ${d} ${plural(d, 'день', 'дня', 'дней')} назад.`} Сохраните файл на компьютер или в облако: если с сервером что-то случится, данные клиентов останутся у вас.</p></div>`;
}
// скачали копию: убрать напоминание сразу, не дожидаясь обновления данных
document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[data-bkdl]'); if (a && S.data) { S.data.backupDl = new Date().toISOString(); setTimeout(() => { const open = !!document.querySelector('#sheet:not([hidden]) [data-bkdl]'); render(true); if (open) alertsSheet(); }, 400); } });
/** Клиенты, которые попросили удалить свои данные (политика конфиденциальности: удаляем в течение 30 дней). */
const eraseList = () => (isOwner() ? [...S.clients.values()].filter((c) => c.erase_req_at).sort((a, b) => a.erase_req_at.localeCompare(b.erase_req_at)) : []);
function eraseTile() {
  const list = eraseList();
  if (!list.length) return '';
  return `<div class="tile s2 rem" data-t="erase"><div class="row"><span class="lbl sp">Просят удалить данные · ${list.length}</span></div>
    <ul class="list">${list.map((c) => { const left = 30 - Math.floor((Date.now() - Date.parse(c.erase_req_at)) / 864e5); return `<li><span class="sp"><span class="t">${esc(c.name)}</span> <span class="small ${left <= 5 ? 'erlate' : 'mute'}">· ${left > 0 ? `осталось ${left} ${plural(left, 'день', 'дня', 'дней')}` : 'срок прошёл'}</span></span><span class="row nw"><button class="btn sm" data-act="openclient" data-id="${c.id}">Карточка</button></span></li>`; }).join('')}</ul>
    <p class="small mute">В карточке клиента удалите данные или отметьте, что клиент передумал.</p></div>`;
}
function debtTile(T) {
  const list = debtList(T), owe = list.filter((x) => !x.courier), top = list.slice(0, 6);
  const total = sum(owe, (x) => x.amount), cash = sum(list.filter((x) => x.courier), (x) => x.amount);
  const note = [list.some((x) => x.wait) ? 'Кому напомнили за последние 2 дня — ниже, ждём оплату.' : '', cash ? `Курьер привезёт наличными ещё ${nf(cash)} сум.` : ''].filter(Boolean).join(' ');
  return `<div class="tile s2 rem debts" data-t="debt"><div class="row"><span class="lbl sp">Должники${owe.length ? ` · ${owe.length}` : ''}</span>${total ? `<span class="big m">${bigAmt(total)}</span>` : ''}</div>
    ${top.length ? `<ul class="list">${top.map((x) => debtRow(x, T)).join('')}</ul>${list.length > top.length ? `<a class="more" href="#money">Все ${list.length} →</a>` : ''}${note ? `<p class="small mute">${esc(note)}</p>` : ''}` : '<p class="mute">Все оплатили — долгов нет.</p>'}</div>`;
}
function remTile(title, list, row, f, empty, T) {
  const act = list.filter((x) => !x.done), top = [...act.slice(0, 5), ...list.filter((x) => x.done).slice(0, 3)], n = act.filter((x) => !x.wait).length;
  const notes = [n < act.length ? 'Кому уже написали за последние 2 дня — внизу списка, ждём ответ.' : '', list.length > act.length ? `Продлившие и отказавшиеся видны ещё ${KEEP_DONE} дня.` : ''].filter(Boolean).join(' ');
  return `<div class="tile s2 rem" data-t="${f}"><div class="row"><span class="lbl sp">${esc(title)}${act.length ? ` · ${act.length}` : ''}</span>${act.length > 5 ? `<button class="linkbtn" data-act="cfgo" data-k="${f}">Все ${act.length} →</button>` : ''}</div>
    ${top.length ? `<ul class="list">${top.map((x) => row(x, T)).join('')}</ul>${notes ? `<p class="small mute">${esc(notes)}</p>` : ''}` : `<p class="mute">${esc(empty)}</p>`}</div>`;
}
/** Плитка «Направления»: сколько активных подписок по каждой программе. */
function dirTile(T) {
  const on = live().filter((s) => subState(s, T).k === 'on' && !s.trial), n = on.length;
  const cnt = Object.fromEntries(DK.map((d) => [d, on.filter((s) => dirOf(s) === d).length]));
  return `<div class="tile"><div class="lbl">Направления</div>${n ? `<ul class="dirl">${DK.map((d) => `<li><span>${esc(DIR[d].n)}</span><b class="num">${cnt[d]}</b><i class="bar"><i data-w="${cnt[d] / n * 100}"></i></i></li>`).join('')}</ul>` : '<p class="mute">Активных подписок пока нет.</p>'}</div>`;
}
/** Еженедельный опрос: вес и самочувствие одной записью. */
function checkinForm(cid, back) {
  const c = S.clients.get(cid) || {}, last = lastNote(cid);
  sheet(`<div class="sh"><div><h2 id="sh-title">Еженедельный опрос</h2><div class="sub">${esc(c.name)}${last ? ' · прошлая запись ' + esc(fds(last)) : ''}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="checkin" data-id="${cid}"${back ? ' data-back="1"' : ''}>
    <label class="f">Вес сегодня, кг<input name="weight_kg" inputmode="decimal" autocomplete="off" placeholder="${c.weight_kg ? esc(kgf(c.weight_kg)) : 'например, 68,5'}"><span class="hint">${c.weight_kg ? 'Было ' + esc(kgf(c.weight_kg)) + ' кг — изменение запишется в заметки' : 'Можно оставить пустым'}</span></label>
    <label class="f wide">Самочувствие и пожелания<textarea name="text" placeholder="Например: бодрее, наедается; просит меньше гречки"></textarea><span class="hint">Если какое-то блюдо не нравится — отметьте его в «Замене блюд»</span></label>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Записать</button></div></form>`);
}
function weekText(cid) {
  const c = S.clients.get(cid) || {}, name = (c.name || '').split(' ')[0];
  return `Здравствуйте, ${name}! Это ${C().brand}. Как самочувствие на этой неделе? Напишите, пожалуйста, ваш вес сегодня утром — отметим, как идёт. И если какое-то блюдо не понравилось, скажите: заменим его на другое.`;
}

/* ================= Сегодня ================= */
/** Доставка вечером (2.0.0): лаймовая карточка — сколько доставлено, полоска на каждый адрес по маршруту, следующая остановка. */
function dlvCard(T, dl) {
  const st = dl.items.map((x) => dget(T, 'ev', x.s.id).status || ''), n = dl.items.length, ok = st.filter((x) => x === 'ok').length;
  const ni = st.findIndex((x) => !x), nx = ni >= 0 ? dl.items[ni] : null, addr = nx ? [nx.c.district, nx.c.addr].filter(Boolean).join(', ') : '';
  const foot = !n ? (dl.dates.length ? 'Адресов на вечер нет' : 'Сегодня вечером доставки нет')
    : nx ? `<span class="mute2">Следующая:</span> <b data-raw>${esc(nx.c.name)}</b>${addr ? `<span data-raw>, ${esc(addr)}</span>` : ''}`
    : ok === n ? 'Все адреса доставлены' : 'Все адреса отмечены';
  return `<a class="tile lime s2 dlvc" href="#delivery" aria-label="Доставка вечером: ${ok} из ${n}"><div class="row"><span class="lbl sp">Доставка вечером</span><span class="dlvc-t num">19:00–22:00</span></div>
    <div class="big dlvc-n">${ok}${NB}из${NB}${n}</div>
    ${n ? `<div class="segs" aria-hidden="true">${st.map((x, i) => `<i class="${x}" data-n="${i}"></i>`).join('')}</div>` : ''}<div class="dlvc-next">${foot}</div></a>`;
}
/** Сколько контейнеров разложено за день — те же отметки, что в «Фасовке по весу» на «Кухне». */
function packCount(k) {
  let on = 0, tot = 0;
  for (const b of k.blocks) for (const m of b.meals) if (m.eq > 0) { const x = fzPack(m); on += x.on; tot += x.total; }
  return { on, tot };
}
function kitchenTile(k, cls) {
  const p = packCount(k);
  return `<a class="tile ${cls}" href="#kitchen"><div class="lbl">Кухня</div>${p.tot ? `<div class="big bottom-line">${p.on}<small>${NB}/${NB}${p.tot}</small></div><div class="sub">контейнеров разложено</div><div class="bar"><i data-w="${p.on / p.tot * 100}"></i></div>` : `<div class="big bottom-line">0</div><div class="sub">сегодня раскладывать нечего</div>`}</a>`;
}
function cashToday(dl, collect) {
  const n = dl.items.filter((x) => x.s.collect).length;
  return `<a class="tile deep" href="#delivery"><div class="lbl">Наличными</div><div class="big s bottom-line">${nf(collect)}</div><div class="sub">сум собрать сегодня${n ? ` · ${n} ${plural(n, 'адрес', 'адреса', 'адресов')}` : ''}</div></a>`;
}
/** «Нужно внимание» (2.0.0): сколько дел в каждом списке ниже; нажатие — к этому списку. И три быстрые кнопки. */
function attnTile(T, k) {
  const rows = [], add = (n, t, key, tone) => { if (n > 0) rows.push(`<button type="button" class="attn-r" data-act="tgo" data-k="${key}"><span class="attn-n ${tone}">${n}</span><span class="sp">${esc(t)}</span>${ic('right', 's')}</button>`); };
  const cashIn = [...S.dlv.values()].filter((v) => v.kind === 'ev' && v.date === T && v.cash > 0 && !v.cash_accepted).length;
  add(eraseList().length, 'Просят удалить данные', 'erase', 'red');
  add(debtList(T).filter((x) => !x.courier).length, 'Ждут оплату', 'debt', 'red');
  add(renewList(T).filter((x) => !x.done).length, 'Продлить подписку', 'renew', 'lime');
  add(weeklyList(T).length, 'Спросить вес и самочувствие', 'week', 'soft');
  add(cashIn, 'Принять наличные у курьера', 'cashin', 'amber');
  add(sum(k.blocks, (b) => b.excl.length), 'Исключения и замены на кухне', 'excl', 'amber');
  if (backupStale()) add(1, 'Скачать копию базы', 'backup', 'amber');
  return `<div class="tile s2 attn"><div class="lbl">Нужно внимание</div>${rows.length ? `<div class="attn-l">${rows.join('')}</div>` : '<p class="mute">Срочных дел нет — всё спокойно.</p>'}
    <div class="quick"><button type="button" class="btn" data-act="client">${ic('plus', 's')}Клиент</button><button type="button" class="btn" data-act="payin">${ic('plus', 's')}Оплата</button><button type="button" class="btn" data-act="exp">${ic('plus', 's')}Расход</button></div></div>`;
}
function vToday() {
  const T = S.date, own = isOwner(), role = S.me.role;
  let tomorrow = addD(T, 1); for (let i = 0; i < 7 && !isWork(tomorrow); i++) tomorrow = addD(tomorrow, 1);
  const rT = rationsOn(tomorrow), dl = courierFor(T), k = kitchenFor(T), ev = k.dates;
  const hello = S.me.name.split(' ')[0];
  const head = `<div class="head"><div><h1>${T === S.data.today ? 'Здравствуйте, <span data-raw>' + esc(hello) + '</span>' : esc(WDF[wd(T)][0].toUpperCase() + WDF[wd(T)].slice(1)) + ', ' + esc(fdl(T))}</h1>
    <div class="sub">${T === S.data.today ? esc(WDF[wd(T)]) + ', ' + esc(fdl(T)) + ' · ' : ''}${isWork(T) ? 'рабочий день' : 'выходной по графику'}${inRamadan(T) ? ' · Рамадан' : ''}</div></div></div>`;
  const tiles = [];
  const go = (href, label) => `<a class="go" href="${href}" aria-label="${esc(label)}">${ic('arrow')}</a>`;
  const chips = (r, on) => { const ks = PK.filter((p) => r[p]); return `<div class="chips">${(ks.length ? ks : ['lite', 'bal', 'sport']).map((p) => `<span class="chip${on === p ? ' on' : ''}">${esc(PL[p].n)} ${r[p] || 0}</span>`).join('')}</div>`; };
  const cnt = rcnt;
  const cookToday = Object.fromEntries(PK.map((p) => [p, sum(k.blocks, (b2) => b2.r[p].length)]));
  const collect = sum(dl.items, (x) => x.s.collect || 0);
  const okN = dl.items.filter((x) => dget(T, 'ev', x.s.id).status === 'ok').length;

  // 2.0.0 «Ритм»: наверху — доставка вечером (лаймовая: N из M, полоска на адрес, следующая остановка), кухня и наличные
  const boxes = sum(dl.items, (x) => x.ds.length);
  if (role === 'cook') {
    const n = sum(PK, (p) => cookToday[p]);
    tiles.push(`<div class="tile green s2 r2"><div class="lbl">Готовим сегодня</div><div class="sub">${ev.length ? 'на ' + esc(ev.map(fd).join(' и ')) : 'по графику вечером не везём'}</div>${go('#kitchen', 'Открыть задание кухни')}<div class="huge">${n}<i>.</i></div>${chips(cookToday, 'bal')}</div>`);
    tiles.push(kitchenTile(k, 'lime'));
    tiles.push(`<div class="tile deep"><div class="lbl">Рационы на завтра</div><div class="big bottom-line">${rcount(rT)}</div><div class="sub">${esc(fd(tomorrow))}</div></div>`);
  } else if (role === 'courier') {
    tiles.push(dlvCard(T, dl));
    tiles.push(`<a class="tile" href="#delivery"><div class="lbl">Взять коробок</div><div class="big bottom-line">${boxes}</div><div class="sub">по одной на каждый день питания</div></a>`);
    tiles.push(cashToday(dl, collect));
  } else {
    tiles.push(dlvCard(T, dl));
    tiles.push(kitchenTile(k, ''));
    tiles.push(cashToday(dl, collect));
    if (own) tiles.push(attnTile(T, k));
    tiles.push(`<div class="tile green m2${own ? ' r2' : ' s2'}"><div class="lbl">Рационы на завтра</div><div class="sub">${esc(fd(tomorrow))}</div>${go('#kitchen', 'Открыть кухню')}<div class="huge">${rcount(rT)}<i>.</i></div>${chips(cnt(rT), 'bal')}</div>`);
    if (own) {
      const m = monthMoney(T.slice(0, 7)), tg = target(T.slice(0, 7));
      tiles.push(`<a class="tile" href="#money"><div class="lbl">Выручка, ${esc(MONN[mm(T)].toLowerCase())}</div><div class="big bottom-line">${bigAmt(m.rev)}</div><div class="sub">${tg ? 'план ' + mln(tg.rev) : 'оплаты клиентов'}</div>${tg && tg.rev ? `<div class="bar"><i data-w="${m.rev / tg.rev * 100}"></i></div>` : ''}</a>`);
    }
  }
  if (own) {
    tiles.push(dirTile(T));
    tiles.push(remTile('Продления', renewList(T), renewRow, 'renew', 'Ни у кого подписка не заканчивается в ближайшие 3 дня, недавно закончившихся без продления нет.', T));
    tiles.push(remTile('Еженедельный опрос', weeklyList(T), weekRow, 'week', 'Все клиенты с подпиской отметились на этой неделе: вес и самочувствие записаны.', T));
    const cash = cashTile(T); if (cash) tiles.push(cash);
    tiles.push(debtTile(T));
  }
  if (role !== 'courier') {
    const excl = k.blocks.flatMap((b2) => b2.excl.map((x) => ({ ...x, D: b2.D })));
    tiles.push(`<div class="tile amber ${role === 'cook' ? 's2' : 'm2'}" data-t="excl"><div class="lbl">Исключения и замены</div>${excl.length ? `<ul class="list">${excl.map((x) => `<li><span class="sp"><span class="t">${esc(x.name)}</span> <span class="small">· ${esc(x.plan)}, ${esc(fds(x.D))}</span></span><b>${esc(exclTxt(x))}</b></li>`).join('')}</ul>` : '<p>Сегодня никому не нужно убирать продукты или менять блюда.</p>'}</div>`);
  }
  if (role === 'cook') tiles.push(`<a class="tile s2" href="#kitchen"><div class="lbl">Закупка</div><div class="sub">Список продуктов на 1, 3 или 6 дней с запасом 5%</div><span class="more">Открыть список →</span></a>`);
  if (own) tiles.push(`<div class="tile m2">${hireTile()}</div>`);
  return head + `<div class="bento">${tiles.join('')}</div>`;
}
const exclTxt = (x) => [x.excl ? 'без: ' + x.excl : '', x.zam.length ? 'замена: ' + x.zam.join(', ') : ''].filter(Boolean).join(' · ');
function hireTile() {
  const v = C().variant, days = []; let d = S.date, g = 0;
  while (days.length < 12 && g++ < 30) { if (isWork(d)) days.push(d); d = addD(d, -1); }
  const avg = days.length ? sum(days, (x) => rload(rationsOn(x))) / days.length : 0;
  const steps = HIRE[v] || HIRE.A, next = steps.find(([n]) => avg < n);
  return `<div class="lbl">Когда нанимать</div><div class="big">${avg.toFixed(1).replace('.', ',')}${next ? `<small> / ${next[0]}</small>` : ''}</div>
    ${next ? `<div class="bar"><i data-w="${(avg / next[0] * 100).toFixed(0)}"></i></div><div class="small mute">рационов в день до найма: ${esc(next[1])}</div>` : '<div class="small mute">Все шаги найма по плану пройдены.</div>'}`;
}
/* ================= Подписки: сроки и оплата ================= */
const subPayment = (s) => S.pays.filter((p) => p.kind === 'sub' && p.ref_id === s.id).sort((a, b) => b.date.localeCompare(a.date))[0];
/** Подписки с состоянием на выбранную дату и оплатой; фильтр и поиск — как в разделе «Подписки». */
function subRows(T, f, q) {
  const rows = live().map((s) => { const st = subState(s, T), cl = S.clients.get(s.client_id) || {}; return { s, st, cl, pay: s.paid ? subPayment(s) : null, latest: clientSubs(s.client_id)[0] === s }; })
    .filter((r) => r.cl.id);
  const owes = (r) => !r.s.paid && r.s.price > 0;
  const F = {
    active: (r) => ['on', 'soon'].includes(r.st.k),
    unpaid: owes,
    ending: (r) => r.st.k === 'on' && r.st.left <= 3,
    ended: (r) => r.st.k === 'end' && r.st.last >= addD(T, -30),
    all: () => true,
  };
  const out = rows.filter(F[f] || F.active).filter((r) => qHit(q, [r.cl.name, r.cl.phone].join(' '), r.cl.phone));
  const by = { active: (a, b) => (a.st.k === b.st.k ? (a.st.last || '').localeCompare(b.st.last || '') : a.st.k === 'on' ? -1 : 1), unpaid: (a, b) => a.s.start.localeCompare(b.s.start), ending: (a, b) => a.st.last.localeCompare(b.st.last), ended: (a, b) => b.st.last.localeCompare(a.st.last), all: (a, b) => b.s.start.localeCompare(a.s.start) };
  return { out: out.sort(by[f] || by.active), rows, owes };
}
function vSubs() {
  const T = S.date, f = S.ui.sf || 'active', q = (S.ui.sq || '').trim().toLowerCase(), M = T.slice(0, 7);
  const { out, rows, owes } = subRows(T, f, q);
  const on = rows.filter((r) => r.st.k === 'on'), soon = rows.filter((r) => r.st.k === 'soon'), debt = rows.filter(owes), end3 = rows.filter((r) => r.st.k === 'on' && r.st.left <= 3);
  const paidM = S.pays.filter((p) => p.kind === 'sub' && p.date.slice(0, 7) === M);
  const big = (n) => (n >= 1e6 ? mln(n) : `<span class="nw">${nf(n)}</span> <small>сум</small>`);
  const card = (k, lbl, val, sub, cls = '') => `<button class="tile sstat${cls}${f === k ? ' on' : ''}" data-act="sf" data-k="${k}"><span class="lbl">${lbl}</span><span class="big">${val}</span><span class="small">${sub}</span></button>`;
  const fl = [['active', 'Идут и скоро'], ['unpaid', 'Не оплачены'], ['ending', 'Заканчиваются'], ['ended', 'Закончились'], ['all', 'Все']];
  let h = `<div class="head"><div><h1>Подписки</h1><div class="sub">Сроки и оплата всех подписок · на ${esc(fds(T))}</div></div><button class="btn" data-act="subcsv">${ic('download', 's')}CSV</button></div>
  <div class="sstats">
    ${card('active', 'Идут сейчас', on.length, soon.length ? `и ${soon.length} начнутся` : 'новых пока нет')}
    ${card('unpaid', 'Не оплачено', big(sum(debt, (r) => r.s.price)), `${debt.length} ${plural(debt.length, 'подписка', 'подписки', 'подписок')}${debt.some((r) => r.s.collect) ? ', часть — курьеру' : ''}`, debt.length ? ' warnt' : '')}
    ${card('all', 'Оплачено в ' + MONP[+M.slice(5) - 1], big(sum(paidM, (p) => p.amount)), `${paidM.length} ${plural(paidM.length, 'оплата', 'оплаты', 'оплат')}`)}
    ${card('ending', 'Заканчиваются', end3.length, 'за 3 дня')}
  </div>
  <div class="tools"><input id="ssearch" type="search" placeholder="Имя или телефон" value="${esc(S.ui.sq || '')}" autocomplete="off"><div class="seg">${fl.map(([k, n]) => `<button class="btn sm${k === f ? ' on' : ''}" data-act="sf" data-k="${k}">${n}</button>`).join('')}</div></div>`;
  if (!out.length) return h + `<div class="empty">${rows.length ? 'Под этот фильтр подписок нет.' : 'Подписок пока нет. Оформите первую в карточке клиента.'}</div>`;
  const tot = sum(out, (r) => r.s.price), paidT = sum(out.filter((r) => r.s.paid), (r) => r.s.price);
  h += `<div class="card"><ul class="list subl">${out.map((r) => subRow(r, T)).join('')}</ul>
    <p class="note"><b>${out.length} ${plural(out.length, 'подписка', 'подписки', 'подписок')} на ${money(tot)}</b> · оплачено ${money(paidT)} · не оплачено ${money(tot - paidT)}</p></div>`;
  return h;
}
/** Смена рациона клиентом: эта подписка продолжает прежнюю или продолжена новой. */
const chgPill = (s) => (s.prev_id ? '<span class="pill info">смена рациона</span>' : s.next_id ? '<span class="pill">рацион сменили</span>' : '');
function subRow(r, T) {
  const { s, st, cl } = r;
  const stc = st.k === 'on' ? (st.left <= 3 ? 'warn' : 'ok') : st.k === 'soon' ? 'info' : '';
  const pz = st.k === 'on' && (s.pauses || []).includes(T) ? '<span class="pill">пауза сегодня</span>' : '';
  const pay = s.price <= 0 ? (s.pay_method === 'баланс' ? '<span class="pill ok">оплачено с баланса</span>' : s.prev_id ? '<span class="pill ok">оплачено в прежней подписке</span>' : '<span class="pill">бесплатно</span>') : s.paid && s.collect ? `<span class="pill ok">оплачено</span><span class="pill warn">доплата курьеру ${esc(nf(s.collect))}</span>` : s.paid ? `<span class="pill ok">оплачено${s.pay_method ? ' · ' + esc(s.pay_method) : ''}${r.pay ? ' · ' + esc(fds(r.pay.date)) : ''}</span>` : s.collect ? `<span class="pill warn">курьеру наличными</span>` : '<span class="pill bad">не оплачено</span>';
  const span = st.first ? `${fds(st.first)} – ${fds(st.last)}` : fds(s.start);
  const renew = r.latest && (st.k === 'end' || (st.k === 'on' && st.left <= 3));
  // доставки по подписке: сколько дней питания уже отвезли и сколько ещё везти
  const dv = dlvOf(s), dx = dlvExtra(dv);
  const dlv = dv.total ? `<span class="pill">доставлено ${nf(dv.ok)} из ${nf(dv.total)} · ещё ${nf(dv.left)}</span>${dx ? `<span class="pill warn">${esc(dx)}</span>` : ''}` : '';
  return `<li><span class="sp"><button class="linkbtn t" data-act="openclient" data-id="${cl.id}">${esc(cl.name)}</button> <span class="mute small">· ${esc(subName(s))}${s.trial ? ' · пробные' : ''} · ${s.days} ${plural(s.days, 'день', 'дня', 'дней')} · ${esc(span)}</span><br><span class="pill ${stc}">${esc(st.t)}</span>${pz}${dlv}${pay}${chgPill(s)}${s.sun ? '<span class="pill info">и в воскресенье</span>' : ''}${s.src === 'cabinet' && !s.prev_id ? '<span class="pill info">из кабинета</span>' : ''}</span>
    <span class="row nw"><b class="num">${money(s.price)}</b>${!s.paid && s.price > 0 ? `<button class="btn sm" data-act="paynote" data-id="${s.id}">${ic('send', 's')}Напомнить</button><button class="btn sm pri" data-act="subpay" data-id="${s.id}">Оплачено</button>` : ''}${renew ? `<button class="btn sm" data-act="renew" data-id="${s.id}">${s.trial ? 'Подписка' : 'Продлить'}</button>` : ''}</span></li>`;
}
/** Кнопки «Способ оплаты» — одинаковые в оформлении подписки и при оплате долга. */
/** Способы оплаты; bal — сколько на балансе клиента: тогда первой строкой «с баланса» (деньги клиента уже у нас). */
const methodSeg = (m0, bal) => `${bal > 0 ? `<div class="seg balseg" role="radiogroup"><label class="btn"><input type="radio" class="vh" name="method" value="баланс">с баланса · ${nf(bal)} сум</label></div>` : ''}<div class="seg" role="radiogroup">${METHODS.map((m) => `<label class="btn${m === m0 ? ' on' : ''}"><input type="radio" class="vh" name="method" value="${esc(m)}"${m === m0 ? ' checked' : ''}>${esc(m)}</label>`).join('')}</div>`;
/** Оплата долга по подписке или заказу: способ выбирается в момент оплаты, сумма — цена; back — вернуться в карточку клиента. */
function subPayForm(sid, back) {
  const s = S.subs.get(sid); if (!s) return;
  const cl = S.clients.get(s.client_id) || {};
  const cr = cl.credit || 0, due = s.paid ? (s.collect || 0) : s.price, bal = cr > 0 && due > 0; // можно списать с баланса клиента
  sheet(`<div class="sh"><div><h2 id="sh-title">Оплата подписки</h2><div class="sub">${esc(cl.name)} · ${esc(subName(s))}, ${s.days} ${plural(s.days, 'день', 'дня', 'дней')}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="subpay" data-id="${sid}"${back ? ' data-back="1"' : ''}><p class="wide"><b class="num">${money(due)}</b> <span data-nobal>— запишется в «Деньги» сегодняшним днём.</span></p>
    <div class="f wide">Способ оплаты${methodSeg(s.paid && s.pay_method !== 'баланс' ? s.pay_method : '', bal ? cr : 0)}</div>
    ${bal ? `<p class="wide hint" data-isbal hidden><span>Спишем с баланса клиента:</span> ${money(Math.min(cr, due))}${cr < due ? `<br><span>Останется оплатить:</span> ${money(due - cr)}<br><span>Остаток отметьте потом другим способом.</span>` : ''}<br><span>В раздел Деньги не запишется: эти деньги уже пришли раньше.</span></p>` : ''}
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Оплачено</button></div></form>`);
}
/** Поправить баланс клиента: пополнить (например, деньги пришли переводом) или списать (зачли в подписку, долг). */
function balForm(id) {
  const c = S.clients.get(id); if (!c) return;
  sheet(`<div class="sh"><div><h2 id="sh-title">Баланс клиента</h2><div class="sub">${esc(c.name)} · сейчас ${c.credit < 0 ? '−' + money(-c.credit) : money(c.credit || 0)}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="bal" data-id="${id}">
    <div class="f wide">Что сделать<div class="seg" role="radiogroup"><label class="btn on"><input type="radio" class="vh" name="dir" value="1" checked>Пополнить</label><label class="btn"><input type="radio" class="vh" name="dir" value="-1">Списать</label></div></div>
    <label class="f">Сумма, сум<input name="amount" inputmode="numeric" required placeholder="100 000"></label>
    <label class="f wide">Пояснение<input name="note" maxlength="200" placeholder="Например: перевод на карту, зачли в подписку"></label>
    <p class="wide hint">Клиент увидит изменение в кабинете, в разделе Баланс, и получит уведомление. В раздел Деньги сумма не записывается — если клиент принёс оплату, запишите её там отдельно.</p>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`);
}
function payNoteText(sid) {
  const s = S.subs.get(sid), cl = S.clients.get(s.client_id) || {}, st = subState(s, S.data.today), name = (cl.name || '').split(' ')[0];
  return `Здравствуйте, ${name}! Это ${C().brand}. Напоминаем об оплате подписки «${subName(s)}» на ${s.days} ${plural(s.days, 'день', 'дня', 'дней')}${st.first ? ` (${fds(st.first)} – ${fds(st.last)})` : ''} — ${nf(s.price)} сум. Оплатить можно через Click или Payme, переводом или наличными курьеру. Спасибо!`;
}
/** CSV для Excel: точка с запятой, BOM, текущий фильтр раздела «Подписки». */
function subsCsv() {
  const T = S.date, { out } = subRows(T, S.ui.sf || 'active', (S.ui.sq || '').trim().toLowerCase());
  const cell = (v) => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const head = ['Клиент', 'Телефон', 'Направление', 'Рацион', 'Дней', 'Первый день', 'Последний день', 'Состояние', 'Сумма', 'Оплата', 'Способ', 'Дата оплаты'];
  const lines = out.map((r) => [r.cl.name, r.cl.phone, DIR[dirOf(r.s)].n, PL[r.s.plan].n, r.s.days, r.st.first || r.s.start, r.st.last || '', r.st.t, r.s.price, r.s.price <= 0 ? 'бесплатно' : r.s.paid ? 'оплачено' : r.s.collect ? 'курьеру наличными' : 'не оплачено', r.s.paid ? r.s.pay_method : '', r.pay ? r.pay.date : ''].map(cell).join(';'));
  const blob = new Blob(['\ufeff' + [head.join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ritmo-podpiski-${T}.csv`; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ================= Клиенты ================= */
function vClients() {
  const T = S.date, q = S.ui.q.trim().toLowerCase(), f = S.ui.cf;
  const rn = new Map(renewList(T).filter((x) => !x.done).map((x) => [x.c.id, x])), wk = new Map(weeklyList(T).map((x) => [x.c.id, x]));
  const rows = [...S.clients.values()].map((c) => { const ss = clientSubs(c.id); const cur = ss.find((s) => ['on', 'soon'].includes(subState(s, T).k)) || ss[0]; return { c, cur, st: cur ? subState(cur, T) : null }; })
    .filter((r) => qHit(q, [r.c.name, r.c.phone, r.c.addr, r.c.district].join(' '), r.c.phone))
    .filter((r) => f === 'all' || (f === 'active' && r.st && ['on', 'soon'].includes(r.st.k)) || (f === 'renew' && rn.has(r.c.id)) || (f === 'week' && wk.has(r.c.id)) || (f === 'none' && (!r.st || ['end', 'none'].includes(r.st.k))) || (f === 'unpaid' && r.cur && !r.cur.paid && r.cur.price > 0) || (f === 'nogeo' && !hasGeo(r.c)))
    .sort((a, b) => a.c.name.localeCompare(b.c.name, 'ru'));
  const active = live().filter((s) => ['on', 'soon'].includes(subState(s, T).k)).length;
  const fl = [['all', 'Все'], ['active', 'С подпиской'], ['renew', `Продлить${rn.size ? ' ' + rn.size : ''}`], ['week', `Опрос${wk.size ? ' ' + wk.size : ''}`], ['none', 'Без подписки'], ['unpaid', 'Не оплачено'], ['nogeo', 'Без точки']];
  let h = `<div class="head"><div><h1>Клиенты</h1><div class="sub">${S.clients.size} в базе · ${active} ${plural(active, 'активная подписка', 'активные подписки', 'активных подписок')}</div></div><button class="btn pri" data-act="client">${ic('plus', 's')}Клиент</button></div>
  <div class="tools"><input id="csearch" type="search" placeholder="Имя, телефон или адрес" value="${esc(S.ui.q)}" autocomplete="off"><div class="seg">${fl.map(([k, n]) => `<button class="btn sm${k === f ? ' on' : ''}" data-act="cf" data-k="${k}">${n}</button>`).join('')}</div></div>`;
  if (!rows.length) return h + `<div class="empty">${S.clients.size ? 'Никто не подходит под фильтр.' : 'Клиентов пока нет. Добавьте первого — например, коллегу из Ocean.'}${!S.clients.size ? `<div class="row"><button class="btn pri" data-act="client">${ic('plus', 's')}Добавить клиента</button><button class="btn" data-act="demoload">Загрузить пример</button></div>` : ''}</div>`;
  return h + `<div class="card">${rows.map((r) => {
    const s = r.cur;
    const stp = r.st ? `<span class="pill ${r.st.k === 'on' ? (r.st.left <= 3 ? 'warn' : 'ok') : r.st.k === 'soon' ? 'info' : ''}">${esc(r.st.t)}</span>` : '<span class="pill">нет подписки</span>';
    const pay = s ? (s.paid ? (s.collect ? '<span class="pill warn">доплата курьеру</span>' : '') : s.collect ? '<span class="pill warn">курьеру наличными</span>' : s.price > 0 ? '<span class="pill bad">не оплачено</span>' : '') : '';
    return `<a class="item" href="#clients" data-act="openclient" data-id="${r.c.id}"><span class="ava">${esc(initials(r.c.name))}</span><span class="body"><b>${esc(r.c.name)}</b><span class="meta"><span class="small mute nw">${esc(r.c.phone || 'без телефона')}</span>${s ? `<span class="pill">${esc(subName(s))}${s.trial ? ' · проба' : ''}</span>` : ''}${stp}${pay}${rn.has(r.c.id) ? `<span class="pill warn">продлить${rn.get(r.c.id).rem ? ' · написали ' + esc(fds(rn.get(r.c.id).rem)) : ''}</span>` : ''}${wk.has(r.c.id) ? `<span class="pill info">опрос${wk.get(r.c.id).last ? ': ' + esc(agoTxt(wk.get(r.c.id).ago)) : ''}</span>` : ''}${r.c.excl ? `<span class="pill warn">без: ${esc(r.c.excl)}</span>` : ''}</span></span></a>`;
  }).join('')}</div>`;
}
/* ================= калории и подбор рациона ================= */
const ACT = { min: [1.2, 'Почти без движения', 'офис, без тренировок'], low: [1.375, 'Лёгкая', '1–3 тренировки в неделю или много ходит'], mid: [1.55, 'Средняя', '3–5 тренировок в неделю'], high: [1.725, 'Высокая', '6–7 тренировок в неделю'], max: [1.9, 'Очень высокая', 'спорт дважды в день или тяжёлый труд'] };
const GOAL = { lose: 'Похудеть', keep: 'Держать вес', gain: 'Набрать массу' };
const kgf = (v) => (Math.round(+v * 10) / 10).toLocaleString('ru-RU');
const bmiCat = (b) => (b < 18.5 ? ['недостаток веса', 'warn'] : b < 25 ? ['норма', 'ok'] : b < 30 ? ['избыточный вес', 'warn'] : ['ожирение', 'bad']);
/** Норма калорий по Миффлину — Сан Жеору с учётом активности и цели; рацион — ближайший по калорийности. */
function calc(c) {
  const age = c && c.birth_year ? +S.data.today.slice(0, 4) - c.birth_year : 0, w = +(c && c.weight_kg), h = +(c && c.height_cm);
  // 2.6.0: «работа и быт» + виды спорта (public/activity.js, как server/domain.js bodyNorm); старые анкеты — по уровню активности
  const fresh = !!(c && RtAct.LIFE_K[c.life]);
  if (!c || !['m', 'f'].includes(c.sex) || !(age > 0) || !(w > 0) || !(h > 0) || !(fresh || ACT[c.activity]) || !GOAL[c.goal]) return null;
  const bmr = RtAct.bmrOf(c.sex, age, h, w), act = fresh ? RtAct.tdee(bmr, c.life, c.sports, w) : null;
  const tdee = act ? act.tdee : bmr * ACT[c.activity][0], bmi = w / (h / 100) ** 2, warn = [];
  let goal = c.goal;
  if (goal === 'lose' && bmi < 18.5) { goal = 'keep'; warn.push('ИМТ ниже 18,5 — худеть не советуем, норма посчитана на поддержание веса.'); }
  if (age < 18) warn.push('Клиенту меньше 18 лет — формула рассчитана на взрослых, норму лучше согласовать с врачом.');
  const floor = c.sex === 'm' ? 1600 : 1200; // как bodyNorm в server/domain.js
  const target = Math.round((goal === 'lose' ? Math.max(tdee * 0.8, floor) : goal === 'gain' ? tdee * 1.12 : tdee) / 10) * 10;
  const pw = bmi > 30 ? 25 * (h / 100) ** 2 : w; // при ожирении белок считаем от веса при ИМТ 25
  const protein = Math.round(pw * (goal === 'keep' ? 1.3 : 1.6) / 5) * 5;
  const K = C().kcal || {};
  const plans = PK.filter((k) => PL[k].full && +K[k] > 0).map((k) => ({ k, kcal: +K[k], diff: +K[k] - target })).sort((a, b) => a.kcal - b.kcal);
  const best = pickPlan(plans, goal);
  return { age, tdee: Math.round(tdee / 10) * 10, bmi, target, protein, plans, best, pace: (target - tdee) * 7 / 7700, warn, goal, how: act ? RtAct.explain(bmr, act) : [] };
}
/** Активность клиента словами: «сидячая работа · Плавание 2 × 45 мин» — каждый кусок своим текстом (переводится отдельно). */
const actWords = (c) => (RtAct.LIFE_K[c.life] ? RtAct.parts(c.life, c.sports).map(([a, b]) => `<span>${esc(a)}</span>${b ? ` <span>${esc(b)}</span>` : ''}`).join(' · ') : ACT[c.activity] ? `<span>${esc(ACT[c.activity][1].toLowerCase())}</span>` : '');
/** Похудение — самый сытный рацион, который не выше нормы; набор — самый лёгкий, который не ниже; поддержание — ближайший. */
function pickPlan(plans, goal) {
  const near = plans.reduce((a, b) => (Math.abs(b.diff) < Math.abs(a.diff) ? b : a));
  const under = plans.filter((p) => p.diff <= 50), over = plans.filter((p) => p.diff >= -50);
  return goal === 'lose' ? (under.length ? under[under.length - 1] : plans[0]) : goal === 'gain' ? (over.length ? over[0] : plans[plans.length - 1]) : near;
}
/** Направление по умолчанию: цель из расчёта калорий (при высокой нагрузке и цели «держать вес» — «Спорт»), иначе как в прошлой подписке. */
function dirDefault(cl) {
  if (!cl) return 'keep';
  if (cl.goal === 'lose' || cl.goal === 'gain') return cl.goal;
  if (cl.goal === 'keep') return ['high', 'max'].includes(cl.activity) ? 'sport' : 'keep';
  const last = clientSubs(cl.id)[0];
  return last ? dirOf(last) : 'keep';
}
/** Рацион для направления: по калориям клиента с целью направления (крупному мужчине для похудения может подойти и «Спорт»),
    без расчёта — первый подходящий для направления. */
function dirPlan(cl, d) {
  const D = DIR[d], kc = cl && cl.id ? calc({ ...cl, goal: D.calc }) : null;
  if (kc) return { k: kc.best.k, p: kc.best, kc };
  return { k: D.plans[0] };
}
const dirFits = (d, k, r) => DIR[d].plans.includes(k) || (r && r.k === k);
function kcRec(r) {
  const p = r.best;
  let t = `Рекомендуем «${PL[p.k].n}»: ~${nf(p.kcal)} ккал при норме ${nf(r.target)}.`;
  if (p.diff < -150) t += ` До нормы не хватает ~${nf(-p.diff)} ккал — предложите ${-p.diff > 450 ? 'ланч-бокс и перекусы' : 'дополнительный перекус'}.`;
  else if (p.diff > 150) t += ` Это на ~${nf(p.diff)} ккал больше нормы.`;
  if (r.goal === 'lose' && r.pace < -0.05) t += ` При такой норме — примерно −${kgf(-r.pace)} кг в неделю.`;
  if (r.goal === 'gain' && r.pace > 0.05) t += ` При такой норме — примерно +${kgf(r.pace)} кг в неделю.`;
  return t;
}
function kcSection(c) {
  const r = calc(c);
  if (!r) return `<section class="card"><header><h2>Калории и рацион</h2></header><p class="mute">Укажите пол, возраст, рост, вес, активность и цель — посчитаем норму калорий и подберём рацион.</p><div class="row"><button class="btn sm pri" data-act="body" data-id="${c.id}">${ic('target', 's')}Рассчитать калории</button></div></section>`;
  const [bc, bk] = bmiCat(r.bmi);
  return `<section class="card kc"><header><h2>Калории и рацион</h2><button class="btn sm" data-act="body" data-id="${c.id}">Изменить данные</button></header>
    <div class="kc-grid"><div class="kc-main"><b>${nf(r.target)}</b><span>ккал в день — норма для цели «${GOAL[r.goal]}»</span></div><div><b>${nf(r.tdee)}</b><span>ккал тратит за день</span></div><div><b>${r.bmi.toFixed(1).replace('.', ',')}</b><span>ИМТ · <span class="pill ${bk}">${bc}</span></span></div><div><b>${r.protein}${NB}г</b><span>белка в день</span></div></div>
    <div class="kc-plans" role="radiogroup" aria-label="Рацион">${r.plans.map((p) => `<button type="button" role="radio" aria-checked="${p.k === r.best.k}" class="kc-plan${p.k === r.best.k ? ' on' : ''}" data-act="kcpick" data-k="${p.k}"><b>${PL[p.k].n}${ic('check', 's')}</b><span class="kc-k">~${nf(p.kcal)} ккал</span><span class="small nw">${nf(C().prices[p.k])}/день</span><span class="small">${p.diff === 0 ? 'ровно норма' : (p.diff > 0 ? '+' : '−') + nf(Math.abs(p.diff)) + ' к норме'}</span>${p.k === r.best.k ? '<span class="kc-rec">рекомендуем</span>' : ''}</button>`).join('')}</div>
    <p class="hint">Рацион подобран по норме калорий. Нажмите на другой, чтобы оформить его.</p>
    <p>${esc(kcRec(r))}</p>${r.how.map((l) => `<p class="hint">${esc(l)}</p>`).join('')}${r.warn.map((w) => `<p class="hint warn-t">${esc(w)}</p>`).join('')}
    <div class="row"><button class="btn sm pri" data-act="sub" data-cid="${c.id}" data-plan="${r.best.k}" data-kcgo>${ic('plus', 's')}<span>Оформить «${PL[r.best.k].n}»</span></button></div>
    <p class="hint">${c.sex === 'm' ? 'Мужчина' : 'Женщина'}, ${r.age} ${plural(r.age, 'год', 'года', 'лет')}, ${c.height_cm} см, ${kgf(c.weight_kg)} кг · активность: ${actWords(c)}. Ориентир по формуле Миффлина — Сан Жеора, не замена консультации врача.</p>${hintBox(c)}</section>`;
}
/** После записи веса: рацион больше не по норме — клиенту предложен другой (в кабинете, «Новостях» и push). */
function hintToast(r) { if (r && r.hint && !r.hint.skipped) toast(`Клиенту предложили «${r.hint.rec_name}» — по новому весу`); }
/** Рацион под новый вес (server/planhint.js): клиент похудел или набрал, и рацион подписки уже не по норме.
    Клиенту совет показан в кабинете — здесь видно, что предложили и не отложил ли он. */
function hintBox(c) {
  const h = (S.data.planHints || []).find((x) => x.client_id === c.id);
  if (!h) return '';
  return `<div class="kc-hint"><div class="small mute">Совет клиенту в кабинете</div>${h.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
    <p class="small">${h.skipped ? '<span class="pill">Клиент ответил «Не сейчас»</span>' : '<span class="pill info">ждёт ответа клиента</span>'} <span class="mute">Сменить рацион клиент может сам — в кабинете, раздел «Подписка».</span></p></div>`;
}
function bodyForm(id) {
  const c = S.clients.get(id) || {}, age = c.birth_year ? +S.data.today.slice(0, 4) - c.birth_year : '';
  const seg = (name, opts, cur) => `<div class="seg${opts.some((o) => o[2]) ? ' wraps' : ''}" role="radiogroup">${opts.map(([v, n, h]) => `<label class="btn${v === cur ? ' on' : ''}"><input type="radio" class="vh" name="${name}" value="${v}"${v === cur ? ' checked' : ''}>${n}${h ? `<span class="hint">${h}</span>` : ''}</label>`).join('')}</div>`;
  sheet(`<div class="sh"><div><h2 id="sh-title">Данные для расчёта калорий</h2><div class="sub">${esc(c.name)}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="body" data-id="${id}">
    <div class="f wide">Пол${seg('sex', [['f', 'Женщина'], ['m', 'Мужчина']], c.sex)}</div>
    <label class="f">Возраст, лет<input name="age" inputmode="numeric" value="${esc(age)}" autocomplete="off"></label>
    <label class="f">Рост, см<input name="height_cm" inputmode="numeric" value="${esc(c.height_cm || '')}" autocomplete="off"></label>
    <label class="f">Вес, кг<input name="weight_kg" inputmode="decimal" value="${c.weight_kg ? esc(kgf(c.weight_kg)) : ''}" autocomplete="off"><span class="hint">Новый вес запишется в заметки — будет видна динамика</span></label>
    <div class="wide">${RtAct.html({ life: c.life || '', sports: c.sports || [] })}</div>
    <div class="f wide">Цель${seg('goal', Object.entries(GOAL), c.goal || 'lose')}</div>
    <div class="wide" id="kc-live"></div>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`);
  bodyLive();
}
function bodyFromForm(f) {
  const g = (n) => (f.querySelector(`[name=${n}]:checked`) || {}).value || '', age = num(f.age.value);
  return { sex: g('sex'), birth_year: age ? +S.data.today.slice(0, 4) - age : null, height_cm: num(f.height_cm.value), weight_kg: +String(f.weight_kg.value).trim().replace(',', '.') || 0, ...RtAct.read(f), goal: g('goal') };
}
function bodyLive() {
  const f = $('[data-form=body]'), el = f && $('#kc-live', f); if (!el) return;
  const r = calc(bodyFromForm(f));
  el.innerHTML = r ? `<div class="kc-prev">${ic('check', 's')}<span>Норма <b>${nf(r.target)} ккал</b> в день · подходит <b>«${PL[r.best.k].n}»</b> (~${nf(r.best.kcal)} ккал)</span></div>` : '<p class="hint">Заполните пол, возраст, рост и вес — норма и рацион посчитаются сразу.</p>';
}
/** Дни питания подписки по доставкам. ok и fail — из отметок курьера за всё время (сервер при каждой отметке считает,
    сколько дней питания было в сумке); nomark — прошедшие вечера без отметки; left — дни, которые ещё повезут. */
function dlvOf(s) {
  const ds = eatDays(s), T = S.data.today, g = s.got || {}, old = addD(T, -90);
  let nomark = 0, left = 0;
  for (const d of ds) {
    const E = evOf(s, d), st = E ? dget(E, 'ev', s.id).status : '';
    if (!E ? d >= T : E >= T) { if (!st) left++; } else if (E >= old && !st) nomark++;
  }
  return { total: ds.length, ok: g.okDays || 0, fail: g.failDays || 0, nomark, left };
}
const dn = (n) => `${nf(n)} ${plural(n, 'день', 'дня', 'дней')}`;
const dlvExtra = (m) => [m.fail ? `не дома — ${dn(m.fail)}` : '', m.nomark ? `без отметки курьера — ${dn(m.nomark)}` : ''].filter(Boolean).join(' · ');
function dlvBox(m, title) {
  if (!m.total) return '';
  const extra = dlvExtra(m);
  return `<div class="meals"><div class="small mute">${esc(title || 'Дни питания')}</div><div class="row"><span>Доставлено <b class="num">${nf(m.ok)}</b> из ${nf(m.total)} ${plural(m.total, 'дня', 'дней', 'дней')}</span><span>Ещё доставить <b class="num">${nf(m.left)}</b></span></div><div class="bar"><i data-w="${m.ok / m.total * 100}"></i></div>${extra ? `<div class="small mute">${esc(extra)}</div>` : ''}</div>`;
}
function openClient(id, quiet) {
  const c = S.clients.get(id); if (!c) { if (quiet) closeSheet(); return; }
  const T = S.date, ss = clientSubs(id), notes = S.notes.filter((n) => n.client_id === id).slice(-8).reverse();
  sheet(`<div class="sh"><div><h2 id="sh-title">${esc(c.name)}</h2><div class="sub">${esc(c.src || '')}${c.promo ? ' · промокод ' + esc(c.promo) : ''}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  ${c.erase_req_at ? `<div class="warnbox erasebox"><b>Клиент попросил удалить свои данные</b><br><span>Запрос из кабинета от ${esc(fds(c.erase_req_at.slice(0, 10)))}.</span> <span>Удалите данные в течение 30 дней. Если есть оплаченная подписка или баланс, сначала договоритесь о возврате.</span>
    <div class="row mt"><button class="btn sm danger" data-act="eraseclient" data-id="${id}">Удалить данные</button><button class="btn sm" data-act="erasecancel" data-id="${id}">Клиент передумал</button></div></div>` : ''}
  <div class="row">${c.phone ? `<a class="btn sm" href="${esc(telHref(c.phone))}">${ic('phone', 's')}Позвонить</a><a class="btn sm" href="${esc(tgHref(c.phone))}" target="_blank" rel="noopener">${ic('send', 's')}Telegram</a>` : ''}${hasGeo(c) ? `<a class="btn sm" href="${esc(yRoute(c))}" target="_blank" rel="noopener">${ic('route', 's')}Маршрут</a>` : c.addr ? `<a class="btn sm" href="${esc(mapHref([c.district, c.addr].filter(Boolean).join(', ')))}" target="_blank" rel="noopener">${ic('pin', 's')}На карте</a>` : ''}<button class="btn sm" data-act="client" data-id="${id}">Изменить</button></div>
  <dl class="info-grid card">
    <dt>Телефон</dt><dd>${esc(c.phone || '—')}</dd><dt>Адрес</dt><dd>${esc([c.district, c.addr].filter(Boolean).join(', ') || '—')}</dd>
    <dt>Точка</dt><dd>${hasGeo(c) ? `<a class="num" href="${esc(yPoint(c))}" target="_blank" rel="noopener">${llStr(c)}</a> · <a href="${esc(gPoint(c))}" target="_blank" rel="noopener">Google</a>` : `<span class="mute">не указана</span> · <button class="linkbtn" data-act="client" data-id="${id}">указать</button>`}</dd>
    ${c.mark ? `<dt>Ориентир</dt><dd>${esc(c.mark)}</dd>` : ''}<dt>Баланс</dt><dd class="baldd"><span class="balrow"><b class="num${c.credit < 0 ? ' neg' : ''}">${c.credit < 0 ? '−' + money(-c.credit) : money(c.credit || 0)}</b><button class="btn mini" data-act="baledit" data-id="${c.id}">Изменить</button></span>${c.credit ? `<span class="small mute">${c.credit > 0 ? 'Зачтётся сам при покупке в кабинете. Оформляете или отмечаете оплату здесь — выберите способ оплаты с баланса.' : 'В минусе: в кабинете клиент сначала пополнит баланс, потом сможет купить подписку.'}</span>` : ''}</dd>${c.excl ? `<dt>Исключить</dt><dd><span class="pill warn">${esc(c.excl)}</span></dd>` : ''}${c.note ? `<dt>Заметка</dt><dd>${esc(c.note)}</dd>` : ''}${c.sms_off ? '<dt>SMS</dt><dd><span class="pill">не отправлять</span></dd>' : ''}${c.lang && c.lang !== 'ru' && window.RtI18n ? `<dt>Язык</dt><dd data-raw>${esc(RtI18n.LANGS[c.lang] || c.lang)}</dd>` : ''}${c.pref_meals ? `<dt>Анкета</dt><dd>${esc({ full: 'весь день', ou: 'обед и ужин', brk: 'завтрак и перекус' }[c.pref_meals] || '')}${GOAL[c.goal] ? ' · ' + esc(GOAL[c.goal].toLowerCase()) : ''} <span class="small mute">— из кабинета</span></dd>` : ''}${c.fit_at ? `<dt>Трекер</dt><dd>с ${esc(fds(c.fit_at.slice(0, 10)))}${c.allergy ? ` · <span class="pill warn">аллергии и запреты: ${esc(c.allergy)}</span>` : ''}${c.usual_food ? `<br><span class="small mute">обычно ест: ${esc(c.usual_food)}</span>` : ''}${c.allergy && !c.excl ? '<br><span class="small">Если закажет питание — перенесите запреты в «Исключить из блюд», чтобы их увидел повар.</span>' : ''}</dd>` : ''}${c.cab ? `<dt>Кабинет</dt><dd>заходил${c.sex === 'f' ? 'а' : ''} ${esc(fds(new Date(Date.parse(c.cab.seen) + 5 * 3600000).toISOString().slice(0, 10)))}${c.cab.push ? ' · <span class="pill ok">push включён</span>' : ''}</dd>` : ''}</dl>
  ${kcSection(c)}
  ${weightSection(c)}
  ${swapSection(c)}
  <section class="card"><header><h2>Подписки</h2><button class="btn sm pri" data-act="sub" data-cid="${id}">${ic('plus', 's')}Подписка</button></header>
  ${ss.length > 1 ? dlvBox(ss.map(dlvOf).reduce((a, m) => ({ total: a.total + m.total, ok: a.ok + m.ok, fail: a.fail + m.fail, nomark: a.nomark + m.nomark, left: a.left + m.left }), { total: 0, ok: 0, fail: 0, nomark: 0, left: 0 }), 'Дни питания по всем подпискам') : ''}
  ${ss.length ? `<ul class="list">${ss.map((s) => { const st = subState(s, T); return `<li class="stack">
    <div class="row"><b>${esc(subName(s))}${s.trial ? ' · пробные' : ''}, ${s.days} ${plural(s.days, 'день', 'дня', 'дней')}</b><span class="pill ${st.k === 'on' ? 'ok' : st.k === 'soon' ? 'info' : ''}">${esc(st.t)}</span>${s.src === 'cabinet' ? '<span class="pill info">из кабинета</span>' : ''}</div>
    ${dlvBox(dlvOf(s))}${renewNote(s, T)}<div class="row"><b class="num">${money(s.price <= 0 && s.carry > 0 ? s.carry : s.price)}</b>${s.price <= 0 && s.carry > 0 ? `<span class="pill ok">${s.pay_method === 'баланс' ? 'оплачено с баланса' : 'оплачено в прежней подписке'}</span>` : ''}${s.price > 0 && s.carry > 0 ? `<span class="pill info">+${money(s.carry)} с баланса</span>` : ''}${s.paid ? `<span class="pill ok">оплачено${s.pay_method ? ', ' + esc(s.pay_method) : ''}</span>${s.collect ? `<span class="pill warn">доплата курьеру ${money(s.collect)}</span>` : ''}` : s.collect ? '<span class="pill warn">наличными курьеру</span>' : s.price > 0 ? '<span class="pill bad">не оплачено</span>' : ''}${chgPill(s)}${s.sun ? '<span class="pill info">и в воскресенье</span>' : ''}</div>
    ${(s.pauses || []).length ? `<div class="small mute">Паузы: ${esc(s.pauses.map(fds).join(', '))}</div>` : ''}${s.note ? `<div class="small mute">${esc(s.note)}</div>` : ''}
    <div class="row">${s.price > 0 ? `<button class="btn sm${s.paid ? '' : ' pri'}" data-act="paysub" data-id="${s.id}">${s.paid ? 'Снять оплату' : 'Отметить оплату'}</button>` : ''}<button class="btn sm" data-act="renew" data-id="${s.id}">Продлить</button><button class="btn sm" data-act="pause" data-id="${s.id}">Пауза</button><button class="btn sm" data-act="sub" data-cid="${id}" data-id="${s.id}">Изменить</button><button class="btn sm danger" data-act="delsub" data-id="${s.id}">Удалить</button></div></li>`; }).join('')}</ul>` : '<p class="mute">Подписок ещё не было.</p>'}</section>
  <section class="card"><header><h2>Контакты и самочувствие</h2><div class="row"><button class="btn sm" data-act="askweek" data-id="${id}">${ic('send', 's')}Спросить</button><button class="btn sm pri" data-act="checkin" data-id="${id}">Опрос</button></div></header>${weekStatus(id)}
  <form class="row" data-form="note" data-id="${id}"><input name="text" placeholder="Заметка: например, просит меньше гречки" required class="sp"><button class="btn" type="submit">Записать</button></form>
  ${notes.length ? `<ul class="list">${notes.map((n) => `<li><span class="sp">${esc(n.text)}</span><span class="small mute nw">${esc(fds(n.date))}</span></li>`).join('')}</ul>` : ''}</section>
  <div class="row"><span class="sp"></span>${isOwner() ? `<button class="btn sm ghost danger" data-act="eraseclient" data-id="${id}">Удалить данные навсегда</button>` : ''}<button class="btn sm danger" data-act="delclient" data-id="${id}">Удалить клиента</button></div>`, { client: id, quiet });
}
/** Дневник веса в карточке клиента: записи владельца (опрос, «Калории») и самого клиента из кабинета. */
function weightSection(c) {
  const ws = (S.data.weights || []).filter((w) => w.client_id === c.id);
  if (!ws.length) return '';
  const first = ws[0], last = ws[ws.length - 1], d = last.kg - first.kg, own = ws.filter((w) => w.by_client).length;
  return `<section class="card"><header><h2>Вес</h2><span class="small mute">${ws.length} ${plural(ws.length, 'запись', 'записи', 'записей')}${own ? ` · ${own} — сам${c.sex === 'f' ? 'а' : ''} в кабинете` : ''}</span></header>
    <p><b class="num">${esc(kgf(last.kg))} кг</b> <span class="mute small">на ${esc(fds(last.date))}</span>${ws.length > 1 ? ` · <b class="${d < 0 ? 'ok-t' : d > 0 ? 'warn-t' : ''}">${Math.abs(d) < 0.05 ? 'без изменений' : `${d < 0 ? '−' : '+'}${esc(kgf(Math.abs(d)))} кг`}</b> <span class="mute small">с ${esc(fds(first.date))}</span>` : ''}</p>
    ${ws.length > 1 ? wChart(ws) : ''}</section>`;
}
/** Небольшой график веса (как в кабинете клиента). */
function wChart(ws) {
  const W = 340, H = 150, L = 40, R = 12, Tp = 12, B = 24, D = 86400000;
  const t0 = Date.parse(ws[0].date), t1 = Date.parse(ws[ws.length - 1].date), span = Math.max(t1 - t0, D);
  let lo = Math.min(...ws.map((w) => w.kg)), hi = Math.max(...ws.map((w) => w.kg));
  const pd = Math.max(0.5, (2 - (hi - lo)) / 2); lo = Math.floor((lo - pd) * 2) / 2; hi = Math.ceil((hi + pd) * 2) / 2;
  const x = (dt) => L + (Date.parse(dt) - t0) / span * (W - L - R), y = (v) => Tp + (hi - v) / (hi - lo) * (H - Tp - B);
  const path = ws.map((w, i) => `${i ? 'L' : 'M'}${x(w.date).toFixed(1)},${y(w.kg).toFixed(1)}`).join(' ');
  return `<svg class="wchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="График веса">${[lo, (lo + hi) / 2, hi].map((v) => `<line class="g" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="yl" x="${L - 6}" y="${(y(v) + 4).toFixed(1)}">${esc(kgf(v))}</text>`).join('')}
    <path class="ln" d="${path}"/>${ws.map((w) => `<circle class="pt${w.by_client ? ' own' : ''}" cx="${x(w.date).toFixed(1)}" cy="${y(w.kg).toFixed(1)}" r="3.5"><title>${esc(fds(w.date))}: ${esc(kgf(w.kg))} кг${w.by_client ? ' (клиент)' : ''}</title></circle>`).join('')}
    <text class="xl" x="${L}" y="${H - 6}">${esc(fds(ws[0].date))}</text><text class="xl e" x="${W - R}" y="${H - 6}">${esc(fds(ws[ws.length - 1].date))}</text></svg>`;
}
/** В карточке клиента у последней подписки: напоминали ли о продлении, отмечено ли «не продлевает». */
function renewNote(s, T) {
  if (clientSubs(s.client_id)[0] !== s) return '';
  if (lastRem(s.client_id, ['skip'], s.id)) return `<div class="small"><span class="pill">не продлевает</span> <button class="linkbtn" data-act="unskip" data-id="${s.client_id}">Вернуть в напоминания</button></div>`;
  const x = renewList(T).find((r) => r.s.id === s.id && !r.done);
  if (!x) return '';
  return `<div class="small"><span class="pill warn">пора продлить</span> ${x.rem ? 'Написали ' + esc(fds(x.rem)) + '. ' : ''}<button class="linkbtn" data-act="skiprenew" data-id="${s.id}">Не продлевает</button></div>`;
}
/** Под заголовком «Контакты и самочувствие»: когда была последняя запись и пора ли опрос. */
function weekStatus(cid) {
  const T = S.date, x = weeklyList(T).find((w) => w.c.id === cid), last = lastNote(cid);
  if (x) return `<p class="small"><span class="pill warn">пора опрос</span> ${x.last ? 'Последняя запись ' + esc(agoTxt(x.ago)) : 'Записей ещё не было'}${x.asked ? ' · спросили ' + esc(fds(x.asked)) + ', ждём ответ' : ''}.</p>`;
  return `<p class="small mute">Раз в неделю спрашивайте вес и самочувствие — программа напомнит.${last ? ' Последняя запись ' + esc(agoTxt(dayDiff(last, T))) + '.' : ''}</p>`;
}
function swapSection(c) {
  const sw = c.swaps || [];
  return `<section class="card"><header><h2>Замена блюд</h2><button class="btn sm" data-act="swaps" data-id="${c.id}">${sw.length ? 'Изменить' : 'Выбрать блюда'}</button></header>
  ${sw.length ? `<ul class="list">${sw.map((k) => { const [meal, dish] = k.split('|'), bm = backupOf(meal); return `<li><span class="sp"><span class="small mute">${esc(meal)}:</span> ${esc(dish)}</span><span class="small mute">→ ${esc(bm ? bm[1] : 'без замены')}</span></li>`; }).join('')}</ul>` : '<p class="small mute">Если клиент не ест какое-то блюдо из меню, отметьте его: в эти дни повар положит запасное блюдо того же приёма.</p>'}</section>`;
}
/** Выбор нелюбимых блюд: все блюда 14-дневного меню по приёмам, под каждым приёмом — его запасное блюдо. */
function swapForm(id) {
  const c = S.clients.get(id) || {}, on = new Set(c.swaps || []), days = S.data.menu.days;
  const groups = MEALS.map((meal) => {
    const dishes = new Map();
    days.forEach((d, i) => { for (const [m, dish] of d) if (m === meal) { if (!dishes.has(dish)) dishes.set(dish, []); dishes.get(dish).push(i + 1); } });
    const bm = backupOf(meal);
    return `<fieldset class="swg"><legend>${esc(meal)}</legend><p class="hint">Замена: ${esc(bm ? bm[1] : 'нет запасного блюда')}</p>${[...dishes].map(([dish, ds]) => { const k = meal + '|' + dish; return `<label class="swi"><input type="checkbox" name="sw" value="${esc(k)}"${on.has(k) ? ' checked' : ''}${bm ? '' : ' disabled'}><span>${esc(dish)}<span class="hint">день ${ds.join(', ')}</span></span></label>`; }).join('')}</fieldset>`;
  }).join('');
  sheet(`<div class="sh"><div><h2 id="sh-title">Замена блюд</h2><div class="sub">${esc(c.name)}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="swaps" data-id="${id}"><p class="wide hint">Отметьте блюда, которые клиент не ест. В эти дни вместо них повар положит запасное блюдо того же приёма — оно указано под названием приёма. Аллергии и продукты, которые нельзя, пишите в «Исключить из блюд».</p>
    <div class="wide">${groups}</div>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`);
}
/** «Имя Фамилия» → [имя, фамилия]: для клиентов, у которых фамилия ещё не записана отдельно. */
const splitName = (n) => { const t = String(n || '').trim().replace(/\s+/g, ' '), i = t.indexOf(' '); return i > 0 ? [t.slice(0, i), t.slice(i + 1)] : [t, '']; };
function clientForm(id) {
  const c = id ? S.clients.get(id) : { src: 'Ocean' };
  const dists = [...new Set([...S.clients.values()].map((x) => x.district).filter(Boolean))];
  sheet(`<div class="sh"><h2 id="sh-title">${id ? 'Изменить клиента' : 'Новый клиент'}</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="client" data-id="${id || ''}">
    <label class="f">Имя<input name="first_name" required maxlength="60" value="${esc(c.first_name ?? splitName(c.name)[0])}" autocomplete="off"></label>
    <label class="f">Фамилия<input name="last_name" maxlength="60" value="${esc(c.last_name ?? splitName(c.name)[1])}" autocomplete="off"></label>
    <label class="f">Телефон<input name="phone" inputmode="tel" value="${esc(c.phone)}" placeholder="+998 90 123 45 67"></label>
    <label class="f">Район или махалля<input name="district" list="dl-d" value="${esc(c.district)}"><datalist id="dl-d">${dists.map((d) => `<option value="${esc(d)}">`).join('')}</datalist></label>
    <label class="f">Адрес<input name="addr" value="${esc(c.addr)}"></label>
    <label class="f wide">Ориентир для курьера<input name="mark" value="${esc(c.mark)}" placeholder="Напротив школы №12, синие ворота"></label>
    ${geoField(c, 'client')}
    <label class="f">Откуда пришёл<select name="src">${SRC.map((s) => `<option${s === c.src ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="f">Промокод тренера<input name="promo" value="${esc(c.promo)}"></label>
    <label class="f wide">Исключить из блюд<input name="excl" value="${esc(c.excl)}" placeholder="рыба, орехи"><span class="hint">Аллергия или «не ест» — повар увидит это в задании</span></label>
    <label class="f wide">Заметка<textarea name="note">${esc(c.note)}</textarea></label>
    <label class="f">Язык SMS и уведомлений<select name="lang" data-raw>${Object.entries((window.RtI18n || { LANGS: { ru: 'Русский' } }).LANGS).map(([k, n]) => `<option value="${k}"${k === (c.lang || 'ru') ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><span class="hint">Клиент может сменить сам в кабинете</span></label>
    <label class="chk wide"><input type="checkbox" name="sms_off"${c.sms_off ? ' checked' : ''}> Не отправлять SMS этому клиенту</label>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`);
}
function subForm(cid, sid, renewFrom, planPref) {
  const c = C(), s = sid ? S.subs.get(sid) : null, cl = S.clients.get(cid) || {};
  const dd = dirDefault(cl);
  // рацион, выбранный в «Калориях и рационе», не меняет направление: оно — по цели клиента
  const dir = s ? dirOf(s) : renewFrom ? dirOf(renewFrom) : PL[planPref] && !GOAL[cl.goal] && !DIR[dd].plans.includes(planPref) ? GOAL_PLAN[planPref] : dd;
  let v = s || { plan: PL[planPref] ? planPref : dirPlan(cl, dir).k, days: 12, start: nextWork(S.data.today), trial: false };
  const sel0 = (x) => (x.trial && x.days === 2 ? 't' : x.days);
  if (renewFrom) { const st = subState(renewFrom, S.date); let n = addD(st.last || S.data.today, 1); for (let i = 0; i < 7 && !isWork(n); i++) n = addD(n, 1); const ns = nextStart(S.data.today).D; v = { plan: renewFrom.plan, days: renewFrom.trial ? 12 : renewFrom.days, start: n > ns ? n : ns, trial: false, sun: !!renewFrom.sun }; }
  // с воскресеньями или без — выбор клиента; новая — как работает кухня; у начавшейся подписки поменять нельзя
  if (!s && !renewFrom) v.sun = C().workdays.includes(0);
  const sunAsk = true, sunLock = !!s && s.start <= S.data.today;
  const hadTrial = clientSubs(cid).some((x) => x.trial && x.id !== sid);
  const dayOpts = [['t', 'Пробные 2 дня'], [6, '6 дней'], [12, '12 дней'], [24, '24 дня']];
  const isStd = dayOpts.some(([d]) => d === sel0(v));
  const r0 = dirPlan(cl, dir);
  const plBtn = (k, p) => `<label class="btn${k === v.plan ? ' on' : ''}${dirFits(dir, k, r0) ? '' : ' dim'}"><input type="radio" name="plan" value="${k}"${k === v.plan ? ' checked' : ''} class="vh">${p.n}${c.kcal[k] ? `<span class="hint nw">~${nf(c.kcal[k])} ккал</span>` : ''}<span class="hint nw">${nf(c.prices[k])}/день</span></label>`;
  sheet(`<div class="sh"><div><h2 id="sh-title">${sid ? 'Изменить подписку' : renewFrom ? 'Продление' : 'Новая подписка'}</h2><div class="sub">${esc((S.clients.get(cid) || {}).name)}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="sub" data-id="${sid || ''}" data-cid="${cid}">
    <div class="f wide">Направление<div class="seg dirs" role="radiogroup">${DK.map((d) => `<label class="btn${d === dir ? ' on' : ''}"><input type="radio" name="goal" value="${d}"${d === dir ? ' checked' : ''} class="vh">${DIR[d].n}</label>`).join('')}</div><span class="hint" id="d-hint"></span></div>
    <div class="f wide">Рацион на весь день<div class="seg plans" role="radiogroup">${PKS.filter((k) => PL[k].full).map((k) => plBtn(k, PL[k])).join('')}</div>${PL[v.plan] && PL[v.plan].gone ? `<span class="hint">Снят с продажи</span><div class="seg plans" role="radiogroup">${plBtn(v.plan, PL[v.plan])}</div>` : ''}<span class="hint" id="k-hint"></span></div>
    <div class="f wide">Дней питания<div class="seg" role="radiogroup">${dayOpts.map(([d, n]) => { const pc = d === 't' ? +c.trialPct : +c.disc[d]; return `<label class="btn${sel0(v) === d ? ' on' : ''}"><input type="radio" name="days" value="${d}"${sel0(v) === d ? ' checked' : ''} class="vh">${n}${pc ? `<span class="hint">−${kx(pc)}%</span>` : ''}</label>`; }).join('')}<label class="btn${isStd ? '' : ' on'}"><input type="radio" name="days" value="other"${isStd ? '' : ' checked'} class="vh">Другое</label></div></div>
    <label class="f" data-other${isStd ? ' hidden' : ''}>Сколько дней<input name="days_other" inputmode="numeric" value="${isStd ? '' : esc(v.days)}"></label>
    <label class="f">Первый день питания<input type="date" name="start" value="${esc(v.start)}" required></label>
    <label class="f">Цена, сум<input name="price" inputmode="numeric" value="${esc(nf(s ? s.price : subPrice(v.plan, v.days, v.trial)))}"><span class="hint" id="p-hint"></span></label>
    ${sunAsk ? `<div class="f wide">Питание в воскресенье<div class="seg" role="radiogroup">${[['0', 'Нет, пн–сб'], ['1', 'Да, и в воскресенье']].map(([k, n]) => `<label class="btn${(v.sun ? '1' : '0') === k ? ' on' : ''}${sunLock ? ' dim' : ''}"><input type="radio" class="vh" name="sun" value="${k}"${(v.sun ? '1' : '0') === k ? ' checked' : ''}${sunLock ? ' disabled' : ''}>${n}</label>`).join('')}</div><span class="hint">${sunLock ? 'Подписка уже идёт — воскресенья не меняются. Нужно иначе — пауза или новая подписка.' : `Еду на воскресенье привозим в субботу вечером вместе с понедельником. Цена дня та же.${C().workdays.includes(0) ? '' : ' Блюда — из другой недели меню.'}`}</span></div>` : ''}
    <div class="wide sub-hint" id="s-hint" data-pauses="${esc((s && s.pauses || []).join(','))}"></div>${hadTrial ? '<p class="wide hint">У клиента уже были пробные дни: второй раз по цене пробных не даём.</p>' : ''}
    ${sid ? '' : `<div class="f wide">Оплата<div class="seg" role="radiogroup">${[['now', 'Оплачено сейчас'], ['courier', 'Наличными курьеру'], ['later', 'Позже'], ...((S.clients.get(cid) || {}).credit > 0 ? [['balance', 'С баланса']] : [])].map(([k, n], i) => `<label class="btn${i === 0 ? ' on' : ''}"><input type="radio" name="pay" value="${k}"${i === 0 ? ' checked' : ''} class="vh">${n}</label>`).join('')}</div></div>
    <div class="f wide" data-paymethod>Способ оплаты${methodSeg('')}</div><p class="wide hint" data-paylater hidden></p>`}
    <label class="f wide">Заметка<input name="note" value="${esc(v.note)}"></label>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`);
  dirRefresh($('[data-form=sub]'), false);
  payMode($('[data-form=sub]'));
  subHint();
}
/** Форма подписки: подсказка о направлении, подходящие рационы ярче; pick — выбрать рекомендуемый рацион. */
function dirRefresh(f, pick) {
  if (!f || !f.goal) return;
  const d = f.goal.value, D = DIR[d], r = dirPlan(S.clients.get(f.dataset.cid), d), radios = [...f.querySelectorAll('input[name=plan]')];
  for (const i of radios) i.closest('label').classList.toggle('dim', !dirFits(d, i.value, r));
  if (pick) { for (const i of radios) i.checked = i.value === r.k; for (const i of radios) i.closest('label').classList.toggle('on', i.checked); }
  $('#d-hint', f).textContent = `${D.d} Обычно берут: ${D.plans.map((k) => '«' + PL[k].n + '»').join(', ')}.`;
  const cur = f.plan.value;
  $('#k-hint', f).textContent = r.kc ? `По расчёту калорий для «${D.n}» подходит «${PL[r.k].n}»: ~${nf(r.p.kcal)} ккал при норме ${nf(r.kc.target)}.` + (r.p.diff < -300 ? ` До нормы не хватает ~${nf(-r.p.diff)} ккал — можно добавить ланч-бокс или перекус.` : '') + (cur !== r.k && PL[cur] ? ` Выбран «${PL[cur].n}».` : '') : '';
}
/** Форма подписки: способ оплаты нужен, только если клиент платит сейчас; иначе его выберут при оплате долга. */
function payMode(f) {
  const m = $('[data-paymethod]', f), n = $('[data-paylater]', f); if (!m || !f.pay) return;
  const v = f.pay.value;
  m.hidden = v !== 'now';
  n.hidden = v === 'now';
  const cr = (S.clients.get(f.dataset.cid) || {}).credit || 0;
  n.textContent = v === 'balance' ? `На балансе клиента ${money(cr)}. Спишем стоимость подписки с баланса; если не хватит, остаток запишется в долг. В раздел Деньги не запишется: эти деньги уже пришли раньше.`
    : v === 'courier' ? 'Курьер заберёт наличные при доставке — оплата запишется, когда он сдаст деньги.' : 'Подписка запишется в долг. Способ оплаты выберете, когда клиент заплатит: «Отметить оплату» в карточке или «Оплачено» в разделе «Подписки».';
}
/** Выбор срока в форме подписки: «t» — пробные 2 дня, «other» — своё число. */
function subDays(f) { const v = f.days.value; if (v === 't') return { days: 2, trial: true, other: false }; if (v === 'other') return { days: num(f.days_other.value), trial: false, other: true }; return { days: +v, trial: false, other: false }; }
/** Под ценой — сколько выходит за день питания. */
function priceHint(f) { const el = $('#p-hint', f); if (!el) return; const { days } = subDays(f), p = num(f.price.value); el.textContent = days > 0 && p > 0 ? `≈ ${nf(Math.round(p / days / 100) * 100)} сум за день · считается по прайсу и скидке, можно поправить` : 'Считается по прайсу и скидке, можно поправить'; }
/** Подсказка в форме подписки: от выбранного первого дня — когда первая доставка, сколько выездов, последний день. */
function subHint() {
  const f = $('[data-form=sub]'), el = f && $('#s-hint', f); if (!el) return;
  const T = S.data.today, ns = nextStart(T), start = f.start.value;
  const { days } = subDays(f);
  priceHint(f);
  if (!start || !(days > 0)) { el.innerHTML = `<p class="hint">Ближайшая доставка — ${esc(fd(ns.E))} вечером, первый день питания ${esc(fd(ns.D))}.</p>`; return; }
  const sun = !!(f.sun && f.sun.value === '1');
  const ds = eatDays({ start, days, pauses: (el.dataset.pauses || '').split(',').filter(Boolean), stop_at: null, sun });
  if (!ds.length) { el.innerHTML = '<p class="hint warn-t">Не нашлось рабочих дней — проверьте дату.</p>'; return; }
  const D = ds[0], L = [];
  if (D !== start) L.push(`<p class="hint">${esc(fd(start))} — не рабочий день, питание начнётся ${esc(fd(D))}.</p>`);
  // как на сервере: первый день завтра или позже, а его доставка по графику уже прошла — везём сегодня вечером
  const E0 = deliveredOn(D), fe = D > T && (!E0 || E0 < T) ? T : null;
  const eves = [...new Set(ds.map((d) => evOf({ fe }, d)))];
  const E = eves[0];
  if (fe) L.push(`<p class="sub-first">${ic('delivery', 's')}<span>Первая доставка — <b>сегодня, ${esc(fd(T))} вечером</b>, на ${esc(ds.filter((d) => evOf({ fe }, d) === T).map(fdl).join(' и '))}. ${E0 ? `По графику ${esc(fds(D))} везли ${esc(fd(E0))} — добавим в сегодняшнюю доставку.` : 'Добавим в сегодняшнюю доставку.'}</span></p>`);
  else if (!E) L.push(`<p class="hint warn-t">На ${esc(fd(D))} по графику нет доставки — проверьте «Настройки → Рабочие дни и доставка».</p>`);
  else if (E < T) L.push(`<p class="hint warn-t">Доставка на ${esc(fds(D))} была ${esc(fd(E))} вечером — уже прошла. Ближайший возможный первый день — ${esc(fd(nextWork(T)))}. <button type="button" class="linkbtn" data-act="setstart" data-k="${nextWork(T)}">Поставить ${esc(fds(nextWork(T)))}</button></p>`);
  else {
    const first = ds.filter((d) => evOf({ fe }, d) === E);
    L.push(`<p class="sub-first">${ic('delivery', 's')}<span>Первая доставка — <b>${E === T ? 'сегодня, ' : ''}${esc(fd(E))} вечером</b>, на ${esc(first.map(fdl).join(' и '))}</span></p>`);
  }
  const n = eves.filter(Boolean).length;
  L.push(`<p class="hint">${ds.length} ${plural(ds.length, 'день', 'дня', 'дней')} питания: с ${esc(fd(D))} по ${esc(fd(ds[ds.length - 1]))} · ${n} ${plural(n, 'доставка', 'доставки', 'доставок')}</p>`);
  el.innerHTML = L.join('');
}
function pauseForm(sid) {
  const s = S.subs.get(sid); const ds = eatDays(s).filter((d) => d >= S.data.today);
  sheet(`<div class="sh"><div><h2 id="sh-title">Пауза или остановка</h2><div class="sub">${esc((S.clients.get(s.client_id) || {}).name)} · ${PL[s.plan].n}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <p class="mute">Пауза переносит день питания в конец подписки. Остановка завершает подписку с выбранной даты.</p>
  ${(s.pauses || []).length ? `<div class="row"><span class="small mute">Уже на паузе:</span>${s.pauses.map((d) => `<button class="btn sm" data-act="unpause" data-id="${sid}" data-k="${d}">${esc(fds(d))} ${ic('x', 's')}</button>`).join('')}</div>` : ''}
  ${ds.length ? '' : '<p class="warnbox">Будущих дней питания нет — паузу ставить некуда.</p>'}
  <form class="form" data-form="pause" data-id="${sid}"${ds.length ? '' : ' hidden'}><label class="f">Дата<select name="date">${ds.map((d) => `<option value="${d}">${esc(fd(d))}${deliveredOn(d) && deliveredOn(d) < S.data.today ? ' — уже отвезли' : ''}</option>`).join('')}</select></label>
  <div class="row wide"><button class="btn pri" type="submit" name="mode" value="pause">Пауза в этот день</button><button class="btn" type="submit" name="mode" value="stop">Остановить с этой даты</button>${s.stop_at ? `<button class="btn" type="button" data-act="unstop" data-id="${sid}">Отменить остановку (${esc(fds(s.stop_at))})</button>` : ''}</div></form>`);
}

/* ================= Кухня ================= */
function kNote(u) {
  const L = u.filter((p) => p !== 'bal').map((p) => (PL[p].only ? `«${PL[p].n}» — только ${PL[p].only.join(' и ').toLowerCase()}` : `${PL[p].n} ×${kx(kOf(p))}${PL[p].skip ? ' (без ' + PL[p].skip.join(', ').toLowerCase() + 'а)' : ''}`));
  return `Порции пересчитаны в «${PL.bal.n}»` + (L.length ? ': ' + L.join(', ') + '.' : '.');
}
function vKitchen() {
  const P = S.date, k = kitchenFor(P);
  S.fzm = new Map();
  const lk = canMarkOn(P) ? '' : ' disabled';
  const tick = (key) => { const kk = skey(key); return `<input type="checkbox" data-act="kdone" data-k="${esc(kk)}"${S.marks.has(`${P}|done|${kk}`) ? ' checked' : ''}${lk} aria-label="Готово">`; };
  let h = `<div class="head"><div><h1>Кухня · ${esc(fdl(P))}</h1><div class="sub">${k.dates.length ? 'Готовим рационы на ' + esc(k.dates.map(fd).join(' и ')) + ' — доставка сегодня 19:00–22:00' : 'По графику сегодня вечером рационы не везём'}</div></div>
    <div class="row noprint"><button class="btn" data-act="print">${ic('print', 's')}Печать</button><button class="btn" data-act="copykitchen">${ic('copy', 's')}Текст для Telegram</button></div></div>${lockNote(P)}`;
  // наклейки — сверху: их печатают до фасовки
  const lx = labelsFor(P), lb = lx.boxes.length, lm = sum(lx.boxes, (b) => b.meals.length);
  if (lb) h += `<section class="card noprint"><header><div><h2>Наклейки для термопринтера</h2><div class="small mute">${nf(lb)} ${plural(lb, 'коробка', 'коробки', 'коробок')} и ${nf(lm)} ${plural(lm, 'контейнер', 'контейнера', 'контейнеров')} · наклейка ${nf(lx.L.w)}×${nf(lx.L.h)} мм</div></div>
    <div class="row"><button class="btn" data-act="lblbox">${ic('print', 's')}На коробки</button><button class="btn" data-act="lbldish">${ic('print', 's')}На контейнеры</button></div></header>
    <p class="note">Коробка — клиент на один день питания, наклейки идут в порядке маршрута курьера${C().label.qr !== false ? '; на ней QR-код на личный кабинет' : ''}. Контейнеры идут по приёмам: фасуете блюдо и сразу клеите, имя клиента на каждой наклейке. В окне печати выберите термопринтер, поля — «Нет», масштаб — 100%.</p></section>`;
  for (const b of k.blocks) {
    const u = b.used.length ? b.used : ['bal'];
    h += `<section class="card"><header><div><h2>Питание на ${esc(fd(b.D))}</h2><div class="small mute">День меню ${b.idx + 1} из 14</div></div><div class="row">${u.map((p) => `<span class="pill">${esc(PL[p].n)} ${b.r[p].length}</span>`).join('')}</div></header>
    ${rcount(b.r) ? `<table class="tbl ktbl"><thead><tr><th>Блюдо</th>${u.map((p) => `<th class="num hm">${esc(plCol(p))}</th>`).join('')}<th class="num">Порций<span class="hm"> «${PL.bal.s}»</span></th><th class="c">Готово</th></tr></thead><tbody>${b.meals.map((m) => `<tr${m.zam ? ' class="zam"' : ''}><td><span class="small mute">${esc(m.meal)}${m.zam ? ' · замена' : ''}</span><br>${esc(m.dish)}${m.zam ? `<br><span class="small mute">вместо «${esc(m.zam)}»</span>` : ''}</td>${u.map((p) => `<td class="num hm">${inPlan(p, m.meal) ? m.n[p] : '—'}</td>`).join('')}<td class="num big">${m.eq.toFixed(1).replace('.', ',')}</td><td class="c">${tick(m.key)}</td></tr>`).join('')}</tbody></table><p class="note">${esc(kNote(u))} Сколько грамм класть в контейнер каждого рациона — ниже, в фасовке по весу.</p>` : '<p class="mute">На этот день рационов нет.</p>'}
    ${b.excl.length ? `<div class="warnbox">${b.excl.map((x) => `<b>${esc(x.name)}</b> (${esc(x.plan)}) — ${esc(exclTxt(x))}`).join('<br>')}</div>` : ''}</section>`;
    h += fzCard(b);
  }
  if (!k.blocks.length) h += '<div class="empty">Сегодня готовить нечего: рационов по графику нет.</div>';
  const n = S.ui.kdays, list = ingFor(P, n), total = sum(list, (x) => x.kg * x.price);
  h += `<section class="card"><header><h2>Закупка</h2><div class="row noprint"><div class="seg">${[1, 3, 6].map((d) => `<button class="btn sm${d === n ? ' on' : ''}" data-act="kdays" data-k="${d}">${d} ${plural(d, 'день', 'дня', 'дней')}</button>`).join('')}</div><button class="btn sm" data-act="copybuy">${ic('copy', 's')}Список</button></div></header>
  ${list.length ? `<table class="tbl ktbl"><thead><tr><th>Продукт</th><th class="num">Нужно</th><th class="num hm">Цена за кг</th><th class="num hm">Сумма</th><th class="c">Куплено</th></tr></thead><tbody>${list.map((x) => { const kk = skey(x.name); return `<tr><td>${esc(x.name)}</td><td class="num">${x.name === 'яйцо' ? Math.ceil(x.kg / 0.055) + ' шт' : x.kg.toFixed(x.kg < 1 ? 2 : 1).replace('.', ',') + ' кг'}</td><td class="num hm">${money(x.price)}</td><td class="num hm">${money(x.kg * x.price)}</td><td class="c"><input type="checkbox" data-act="kbought" data-k="${esc(kk)}"${S.marks.has(`${P}|bought|${kk}`) ? ' checked' : ''}${lk} aria-label="Куплено"></td></tr>`; }).join('')}</tbody><tfoot><tr><td colspan="2">Примерно на сумму<span class="only-m"> ${money(total)}</span></td><td class="hm"></td><td class="num hm">${money(total)}</td><td></td></tr></tfoot></table><p class="note">На ${n} ${plural(n, 'рабочий день', 'рабочих дня', 'рабочих дней')} с ${esc(fdl(P))}, с запасом 5%. Цены продуктов меняются в «Настройках».</p>` : '<p class="mute">На эти дни заказов и рационов пока нет.</p>'}</section>`;
  const bk = S.data.menu.backup || [];
  h += `<details class="card noprint"><summary><b>Меню на 14 дней и себестоимость порции «${PL.bal.n}»</b></summary>${S.data.menu.days.map((d, i) => `<h3 class="mt">День ${i + 1} · ${money(sum(d, (m) => dishCost(m[2])))}</h3><ul class="list">${d.map((m) => `<li><span class="sp"><span class="mute">${esc(m[0])}:</span> ${esc(m[1])}</span><span class="num small">${money(dishCost(m[2]))}</span></li>`).join('')}</ul>`).join('')}
  ${bk.length ? `<h3 class="mt">Запасные блюда для замены</h3><ul class="list">${bk.map((m) => `<li><span class="sp"><span class="mute">${esc(m[0])}:</span> ${esc(m[1])} <span class="small mute">· ${esc(m[2].map(([n, g]) => n + ' ' + g).join(', '))}</span></span><span class="num small">${money(dishCost(m[2]))}</span></li>`).join('')}</ul>` : ''}</details>`;
  return h;
}

/* ================= Фасовка по весу ================= */
// Шаг 1 — «Сколько заложили»: норма сырого на всё блюдо (граммы Balance из техкарты × «Порций Balance»); повар вписывает,
// сколько положил на самом деле, если больше нормы. Шаг 2 — взвешивает готовое (всё блюдо или часть: гарнир, мясо…).
// Если заложено больше нормы, лишняя доля готового (1 − норма ÷ заложено по взвешенным продуктам) остаётся в запас,
// а в контейнеры идёт ровно техкарта: вес × множитель рациона ÷ «Порций Balance». Граммы — вниз, чтобы последнему хватило.
// Всё введённое хранится в браузере повара (localStorage) три дня: экран может перерисоваться, телефон — уснуть.
const FZ_LS = 'rt-fz', FZ_PART = () => ({ s: [], w: '', t: '' });
function fzAll() {
  if (!S.ui.fz) { try { S.ui.fz = JSON.parse(localStorage.getItem(FZ_LS) || '{}') || {}; } catch (_) { S.ui.fz = {}; } }
  return S.ui.fz;
}
function fzStore() {
  const lim = addD(S.data.today, -3), o = {};
  for (const [k, v] of Object.entries(fzAll())) if (k.slice(0, 10) >= lim) o[k] = v;
  S.ui.fz = o;
  try { localStorage.setItem(FZ_LS, JSON.stringify(o)); } catch (_) { /* приватный режим браузера — просто не запомнится */ }
}
/** Состояние блюда: a — сколько сырого заложили по продуктам (нет записи — по норме), parts — что взвесили (s — продукты части, пусто — всё блюдо). */
function fzSt(k) {
  const v = fzAll()[k], part = (x) => ({ s: [...((x && x.s) || [])], w: (x && x.w) || '', t: (x && x.t) || '' });
  if (Array.isArray(v)) return { a: {}, parts: v.map(part) }; // так хранила 1.63.0: только веса
  return { a: { ...((v && v.a) || {}) }, parts: v && v.parts && v.parts.length ? v.parts.map(part) : [FZ_PART()] };
}
const fzPut = (k, st) => { fzAll()[k] = st; fzStore(); };
/** Норма сырого на всё блюдо по продуктам, г. */
function fzNorm(m) {
  const o = new Map();
  for (const [n, g] of m.ing) o.set(n, (o.get(n) || 0) + g * m.eq);
  return o;
}
function fzCalc(m, st, x) {
  const norm = fzNorm(m), names = x.s.length ? x.s.filter((n) => norm.has(n)) : [...norm.keys()];
  const nI = sum(names, (n) => norm.get(n)), aI = sum(names, (n) => (num(st.a[n]) > 0 ? num(st.a[n]) : norm.get(n)));
  const f = nI > 0 && aI > nI ? nI / aI : 1, t = num(x.t), w = Math.max(0, num(x.w) - t), give = w * f;
  const rows = PK.filter((p) => m.n[p] > 0).map((p) => ({ p, n: m.n[p], g: m.eq > 0 ? Math.floor((give * kOf(p)) / m.eq) : 0 }));
  const extra = names.filter((n) => num(st.a[n]) > norm.get(n)); // часть продуктов с запасом, а взвесили вместе с остальными
  return { w, t, rows, res: w - give, left: give - sum(rows, (r) => r.n * r.g), bal: m.eq > 0 ? give / m.eq : 0, short: nI > 0 && aI < nI ? 1 - aI / nI : 0, part: extra.length > 0 && extra.length < names.length };
}
function fzOut(m, st, i) {
  const x = st.parts[i], c = fzCalc(m, st, x), tips = [];
  if (!num(x.w)) tips.push('Введите вес — граммы появятся сразу.');
  else if (!c.w) tips.push('Посуда весит не меньше, чем всё вместе, — проверьте вес.');
  else {
    if (c.t) tips.push(`Без посуды ${nf(c.w)} г.`);
    if (c.res >= 1 && c.part) tips.push('Точнее — взвесить продукт с запасом отдельно: нажмите его название выше и добавьте ещё часть для остального.');
    if (c.res >= 1) tips.push(`Отложите в запас ${nf(c.res)} г — это сверх техкарты, примерно ${kx(Math.round((c.res / c.bal) * 10) / 10)} порции Balance.`);
    if (c.short >= 0.01) tips.push(`Заложили меньше нормы — порции выйдут на ${Math.round(c.short * 100)}% меньше техкарты.`);
    tips.push(c.left >= 1 ? `${c.res >= 1 ? 'Кроме запаса останется' : 'Останется'} ${nf(c.left)} г — добавьте понемногу в любые контейнеры.` : 'Разложится ровно, без остатка.');
  }
  const tip = `<p class="small mute fz-tip">${tips.map((x2) => `<span>${x2}</span>`).join(' ')}</p>`;
  // до взвешивания — только сколько контейнеров какого рациона, одной строкой: так блок короче
  if (!c.w) return `<div class="row">${c.rows.map((r) => `<span class="pill">${esc(PL[r.p].s)} ${r.n}</span>`).join('')}</div>${tip}`;
  return `<div class="fz-rows">${c.rows.map((r) => `<div class="fz-r"><span class="fz-pl">${esc(PL[r.p].s)}</span><span class="mute">${r.n} ${plural(r.n, 'контейнер', 'контейнера', 'контейнеров')}</span><b class="num">по ${nf(r.g)} г</b></div>`).join('')}</div>${tip}`;
}
const fzChip = (k, i, n, label, on) => `<button type="button" class="fz-c${on ? ' on' : ''}" data-act="fzsel" data-k="${k}" data-i="${i}" data-ing="${esc(n)}" aria-pressed="${on}">${esc(label)}</button>`;
/** Что вписано в «Сколько заложили»: больше нормы, меньше или ровно. */
function fzMood(m, st) {
  const norm = fzNorm(m), d = Object.keys(st.a).filter((n) => norm.has(n) && num(st.a[n]) > 0).map((n) => num(st.a[n]) - Math.round(norm.get(n)));
  return { any: d.length > 0, txt: d.some((x) => x > 0) ? 'с запасом' : d.some((x) => x < 0) ? 'меньше нормы' : 'по норме', warn: d.some((x) => x !== 0) };
}
function fzDish(m) {
  S.fzm.set(m.key, m);
  const st = fzSt(m.key), norm = fzNorm(m), k = esc(m.key), mood = fzMood(m, st), more = mood.any;
  const tot = sum([...norm.values()], (g) => g), main = [...norm.keys()].filter((n) => norm.get(n) >= tot * 0.04); // в выбор части — без масла, специй, зелени
  const inp = (i, f, x) => `<input name="fz_${f}" inputmode="numeric" autocomplete="off" data-fz="${k}" data-i="${i}" data-f="${f}" value="${esc(x[f])}" placeholder="0">`;
  const pk = fzPack(m), lk = canMarkOn(S.date) ? '' : ' disabled', open = (S.ui.fzOpen || {})[m.key] ?? !pk.full;
  return `<div class="fz-d${pk.full ? ' packed' : ''}${S.fzJust === m.key ? ' just' : ''}${open ? '' : ' shut'}"><button type="button" class="fz-h" data-act="fzopen" data-k="${k}" aria-expanded="${open}"><span class="fz-ht"><span class="small mute">${esc(m.meal)}${m.zam ? ' · замена' : ''}</span><b>${esc(m.dish)}</b></span><span class="fz-c2 num">${pk.on}/${pk.total}</span><span class="fz-ok" aria-hidden="true">${ic('check', 's')}</span>${ic('down', 's gch')}</button><div class="fz-body">
    <details class="fz-a"${more ? ' open' : ''}><summary><span class="fz-st">1. Сколько заложили</span><span class="pill${mood.warn ? ' warn' : ''}">${mood.txt}</span></summary>
      <table class="tbl fz-at"><thead><tr><th>Продукт</th><th class="num">Норма, г</th><th class="num">Заложили, г</th></tr></thead><tbody>${[...norm].map(([n, g]) => `<tr><td>${esc(n)}</td><td class="num mute">${nf(g)}</td><td class="num"><input name="fz_a" inputmode="numeric" autocomplete="off" data-fza="${k}" data-ing="${esc(n)}" value="${esc(st.a[n] || '')}" aria-label="Заложили, г"></td></tr>`).join('')}</tbody></table>
      <p class="small mute">Пусто — заложили ровно по норме. Положили больше — впишите сколько: лишнее программа оставит в запас, а в контейнеры пойдёт ровно по техкарте.</p></details>
    <div class="fz-st">2. Взвесьте готовое</div>
    ${st.parts.map((x, i) => `<div class="fz-p"><div class="fz-s"><span class="small mute">Что взвесили:</span>${fzChip(k, i, '', 'всё блюдо', !x.s.length)}${main.map((n) => fzChip(k, i, n, n, x.s.includes(n))).join('')}${st.parts.length > 1 ? `<button class="btn mini noprint" data-act="fzdel" data-k="${k}" data-i="${i}" aria-label="Убрать эту часть">${ic('x', 's')}</button>` : ''}</div>
      <div class="fz-in"><label class="f">Готовое, г${inp(i, 'w', x)}</label><label class="f">Посуда, г${inp(i, 't', x)}</label></div>
      <div class="fz-out">${fzOut(m, st, i)}</div></div>`).join('')}
    <button class="btn sm noprint" data-act="fzadd" data-k="${k}">${ic('plus', 's')}Ещё часть блюда</button>
    <div class="fz-st fz-st3">3. Разложите по контейнерам</div>
    <div class="fz-pk">${pk.rows.map((r) => `<div class="fz-pr"><span class="fz-pl">${esc(PL[r.p].s)}</span><span class="fz-bx">${r.keys.map((key, i) => { const on = S.marks.has(`${S.date}|pack|${key}`); return `<button type="button" class="fz-b${on ? ' on' : ''}" data-act="fzbox" data-k="${esc(key)}" aria-pressed="${on}" aria-label="${esc(PL[r.p].s)}: контейнер ${i + 1}"${lk}>${ic('check', 's')}</button>`; }).join('')}${r.n > 1 ? `<button type="button" class="btn mini" data-act="fzall" data-k="${esc(r.keys.join(','))}"${lk}>все</button>` : ''}</span></div>`).join('')}</div>
    <p class="small mute">Нажимайте на контейнер, когда положили порцию и закрыли крышку. Отметки видят все повара; разложенное блюдо сворачивается.</p></div></div>`;
}
/** Контейнеры блюда для отметок фасовки (1.65.0): ключ на каждый контейнер каждого рациона; отметки — на день готовки. */
function fzPack(m) {
  const rows = PK.filter((p) => m.n[p] > 0).map((p) => ({ p, n: m.n[p], keys: Array.from({ length: m.n[p] }, (_, i) => `pk_${skey(m.key)}_${p}_${i}`) }));
  const keys = rows.flatMap((r) => r.keys), on = keys.filter((x) => S.marks.has(`${S.date}|pack|${x}`)).length;
  return { rows, total: keys.length, on, full: keys.length > 0 && on === keys.length };
}
function fzCard(b) {
  const ms = b.meals.filter((m) => m.eq > 0);
  if (!ms.length) return '';
  const pks = ms.map(fzPack), on = sum(pks, (x) => x.on), tot = sum(pks, (x) => x.total);
  const html = `<section class="card fz"><header><div><h2>Фасовка по весу · ${esc(fd(b.D))}</h2><div class="small mute">Положили каких-то продуктов больше нормы — сначала впишите сколько, лишнее останется в запас. Потом взвесьте готовое: программа скажет, сколько грамм класть в контейнер каждого рациона.</div></div></header>
    <div class="fz-sum"><b>${on} из ${tot} ${plural(tot, 'контейнера', 'контейнеров', 'контейнеров')} разложено</b><div class="progress"><i data-w="${tot ? (on / tot) * 100 : 0}"></i></div></div>
    ${ms.map(fzDish).join('')}</section>`;
  return html;
}
/** Перерисовать одно блюдо, не трогая страницу: не прыгает прокрутка, не закрывается раскрытый шаг 1. */
function fzRedraw(k, el) {
  const d = el && el.closest('.fz-d'), m = S.fzm && S.fzm.get(k);
  if (!d || !m) { render(true); return null; }
  const open = !!(d.querySelector('details.fz-a') || {}).open, t = document.createElement('div');
  t.innerHTML = fzDish(m);
  const nd = t.firstElementChild; d.replaceWith(nd);
  const det = nd.querySelector('details.fz-a'); if (det && open) det.open = true;
  return nd;
}
function fzInput(t) {
  const k = t.dataset.fz, i = +t.dataset.i, st = fzSt(k), m = S.fzm && S.fzm.get(k);
  if (!st.parts[i]) return;
  st.parts[i][t.dataset.f] = t.value; fzPut(k, st);
  const out = t.closest('.fz-p') && t.closest('.fz-p').querySelector('.fz-out');
  if (m && out) out.innerHTML = fzOut(m, st, i);
}
function fzAInput(t) {
  const k = t.dataset.fza, n = t.dataset.ing, st = fzSt(k), m = S.fzm && S.fzm.get(k), d = t.closest('.fz-d');
  if (num(t.value) > 0) st.a[n] = t.value; else delete st.a[n];
  fzPut(k, st);
  if (!m || !d) return;
  d.querySelectorAll('.fz-out').forEach((o, i) => { o.innerHTML = fzOut(m, st, i); });
  const mood = fzMood(m, st), pl = d.querySelector('.fz-a .pill');
  if (pl) { pl.textContent = mood.txt; pl.classList.toggle('warn', mood.warn); }
}

/* ================= Наклейки для термопринтера ================= */
/** КБЖУ блюда на порцию Ritmo Balance — по сырому весу нетто из техкарт, как в документе «Техкарты». */
function nutrOf(ing) {
  const N = S.data.menu.nutr || {}, r = [0, 0, 0, 0];
  for (const [n, g] of ing) { const v = N[n]; if (v) for (let i = 0; i < 4; i++) r[i] += (g / 100) * v[i]; }
  return r;
}
const ddmm = (d) => `${String(dd(d)).padStart(2, '0')}.${String(mm(d) + 1).padStart(2, '0')}`;
/** Наклейки вечера P: коробка — клиент на один день питания (номер — как в маршруте курьера), контейнер — приём в этой коробке. */
function labelsFor(P) {
  const L = C().label || {}, boxes = [];
  const until = addD(P, Math.max(1, Math.ceil((+L.shelf || 48) / 24)));
  courierFor(P).items.forEach((x, i) => {
    const sw = x.c.swaps || [], k = kOf(x.s.plan);
    x.ds.forEach((D, j) => {
      const meals = [];
      for (const [meal, dish, ing] of S.data.menu.days[menuIdx(D)]) {
        if (!inPlan(x.s.plan, meal)) continue;
        const bm = backupOf(meal), zam = !!bm && sw.includes(meal + '|' + dish), it = zam ? bm : [meal, dish, ing];
        meals.push({ meal, dish: it[1], zam, n: nutrOf(it[2]).map((v) => v * k), sost: [...new Set(it[2].map(([n]) => n))].join(', ') });
      }
      boxes.push({ no: i + 1, s: x.s, c: x.c, D, part: j + 1, parts: x.ds.length, meals, kcal: sum(meals, (m) => m.n[0]) });
    });
  });
  return { P, until, boxes, L };
}
/* Логотип ritmo. на наклейке. На цветном рулоне из типографии (настройка label.roll: band, window) логотип уже напечатан — тогда его не печатаем. */
const lblWm = () => `<span class="l-wm">${esc((C().brand || 'Ritmo').toLowerCase())}<b>.</b></span>`;
const lblDay = (D) => `${WD[wd(D)].toUpperCase()} ${ddmm(D)}`;
/** QR-код на личный кабинет: клиент наводит камеру — открывается вход по SMS. Один на все наклейки вечера. */
let lblQrCache = null;
function lblQr() {
  const url = location.origin + '/'; // кабинет клиента — на главном адресе (короче ссылка — проще QR)
  if (!window.RtQR) return '';
  if (!lblQrCache || lblQrCache.url !== url) { try { lblQrCache = { url, svg: RtQR.svg(url, { level: 'M', quiet: 0, cls: 'l-qrc' }) }; } catch (_) { return ''; } }
  return lblQrCache.svg;
}
/* Наклейки — один вид, «Светлый»: тонкие линии, мало чёрного (термопринтер печатает быстрее и ровнее). */
/** Наклейка пакета: логотип, клиент и адрес, внизу — полный день недели и дата, рацион, калории; QR на кабинет справа. */
function boxLabel(b, x) {
  const c = b.c, zam = b.meals.filter((m) => m.zam).map((m) => m.meal.toLowerCase());
  // «2-й квартал» не рвём на «2-» и «й»; число не отрываем от слова перед ним («Навои, 27», «кв. 8»); строка не начинается с «·»
  const addr = esc([[c.district, c.addr].filter(Boolean).join(', '), c.mark].filter(Boolean).join(NB + '· ')).replace(/ (?=\d)/g, NB).replace(/([^\s,·]+-[^\s,·]+)/g, '<span class="nw">$1</span>');
  const day = WDF[wd(b.D)], date = `<span>${esc(day[0].toUpperCase() + day.slice(1))}</span><span>${esc(`${dd(b.D)} ${MON[mm(b.D)]}`)}</span>`; // день недели полностью, дата — строкой ниже
  const warn = esc([c.excl ? 'Без: ' + c.excl : '', zam.length ? 'Замена: ' + zam.join(', ') : ''].filter(Boolean).join(' · '));
  const qr = x.L.qr !== false ? lblQr() : '', mn = `${b.meals.length} ${plural(b.meals.length, 'приём', 'приёма', 'приёмов')}`;
  return `<div class="lbl vb lbox"><div class="l-head">${lblWm()}</div>
    <div class="l-name">${esc(c.name || '—')}</div>${c.phone ? `<div class="l-b">${esc(c.phone)}</div>` : ''}${addr ? `<div class="l-s l-addr">${addr}</div>` : ''}
    <div class="l-mid"><div class="l-info"><div class="l-when">${date}</div><div class="l-plan">${esc(PL[b.s.plan].n)}</div><div class="l-s l-kc">${mn}${NB}· <b>${nf(b.kcal)} ккал</b></div>${lblWarn(warn)}</div>
    ${qr ? `<div class="l-qr">${qr}<span>Личный кабинет</span></div>` : ''}</div></div>`;
}
const lblWarn = (t) => (t ? `<div class="l-warn"><i>!</i><span>${t}</span></div>` : '');
/** Кружки «какой это приём из N» — картинкой (SVG): на термопринтере все кружки одинаково круглые, рамка одной толщины. */
function lblDots(n, i) {
  if (n < 2) return '';
  const r = 4, sw = 1.5, step = 12.5, a = r + sw / 2, w = step * (n - 1) + 2 * a, mm = (u) => `${(u * 0.19).toFixed(2)}mm`;
  const circles = Array.from({ length: n }, (_, j) => `<circle cx="${(a + j * step).toFixed(2)}" cy="${a}" r="${r}" fill="${j === i ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${sw}"/>`).join('');
  return `<svg class="l-dots" viewBox="0 0 ${w} ${2 * a}" width="${mm(w)}" height="${mm(2 * a)}" aria-hidden="true">${circles}</svg>`;
}
/** Наклейка контейнера: приём и его номер по порядку, блюдо, состав, КБЖУ, клиент, срок годности. */
function dishLabel(b, m, x) {
  const [kc, p, f, u] = m.n.map((v) => Math.round(v)), dots = lblDots(b.meals.length, b.meals.indexOf(m));
  const flags = esc([m.zam ? 'Замена' : '', b.c.excl ? 'без: ' + b.c.excl : ''].filter(Boolean).join(' · '));
  const who = `<b>${esc(b.c.name || '—')}</b> · ${esc(PL[b.s.plan].s)}`, sost = (+x.L.h || 40) >= 35 ? `<div class="l-s l-sost">Состав: ${esc(m.sost)}</div>` : '';
  const date = `<div class="l-s l-date">Изг. ${ddmm(x.P)} · годен до ${ddmm(x.until)} · ${esc(x.L.store || '+2…+6 °C')}</div>`;
  return `<div class="lbl vb ldish"><div class="l-head"><span class="l-pill">${esc(m.meal)}</span>${dots}<span class="l-dd">${esc(lblDay(b.D))}</span></div>
    <div class="l-dish">${esc(m.dish)}</div>${sost}
    <div class="l-kb"><div><b>${nf(kc)}</b><span>ккал</span></div><div><b>${p}</b><span>белки, г</span></div><div><b>${f}</b><span>жиры, г</span></div><div><b>${u}</b><span>углев., г</span></div></div>
    <div class="l-foot"><div class="l-who">${who}${flags ? `<div class="l-w">${flags}</div>` : ''}</div>${lblWm()}</div>${date}</div>`;
}
/** Наклейки контейнеров — по дням питания и приёмам: повар фасует блюдо за блюдом и сразу клеит; имя клиента на каждой. */
function dishLabels(x) {
  const out = [];
  for (const D of [...new Set(x.boxes.map((b) => b.D))].sort()) for (const meal of MEALS) for (const b of x.boxes) if (b.D === D) for (const m of b.meals) if (m.meal === meal) out.push(dishLabel(b, m, x));
  return out;
}
/* Свободное место — под крупный текст. Главные строки растут вместе, в одной пропорции: на коробке — имя, телефон, адрес,
   день и рацион; на контейнере — блюдо, состав и КБЖУ. Растут, пока ничего не стало обрезаться сильнее, чем при обычном
   размере, и над нижней линией остаётся запас 1,2 мм. Короткое имя и адрес — крупнее, длинные — как были. */
const LBL_GROW = '.l-name, .l-b, .l-addr, .l-info, .l-dish, .l-sost, .l-kb';
const LBL_V = '.l-name, .l-addr, .l-dish, .l-sost, .l-w, .l-warn span'; // текст, который обрезается по высоте (многоточие, сжатый состав)
const LBL_H = '.l-who, .l-date'; // строки с многоточием в конце
/** Насколько что вылезло или обрезано, в пикселях: [элемент, сколько, размер шрифта у текста, вид]. Хвосты букв за строкой тоже попадают
    сюда (2–3 пикселя у крупного имени) — поэтому сравниваем с тем, что было при обычном размере, а не с нулём. */
function lblMeasure(n) {
  const out = [], rg = document.createRange();
  out.push([n, Math.max(n.scrollHeight - n.clientHeight, n.scrollWidth - n.clientWidth), 0, 'box']);
  for (const e of n.querySelectorAll('.l-mid, .l-info')) out.push([e, e.scrollHeight - e.clientHeight, 0, 'box']);
  for (const e of n.querySelectorAll('.l-info, .l-kb')) out.push([e, e.scrollWidth - e.clientWidth, 0, 'box']);
  for (const e of n.querySelectorAll(LBL_V)) out.push([e, e.scrollHeight - e.clientHeight, parseFloat(getComputedStyle(e).fontSize) || 1, 'text']);
  // ширину строки берём точно, с дробями (scrollWidth округляет — многоточие появлялось на полпикселя раньше), и с запасом 1 пиксель
  for (const e of n.querySelectorAll(LBL_H)) { rg.selectNodeContents(e); out.push([e, rg.getBoundingClientRect().width + 1 - e.clientWidth, 0, 'line']); }
  return out;
}
function lblGrow(el, grow, max) {
  const slack = 1.2 * 96 / 25.4; // 1,2 мм в пикселях экрана
  const lines = (e) => Math.round(e.scrollHeight / (parseFloat(getComputedStyle(e).lineHeight) || 1e9));
  const st = [];
  for (const n of el.querySelectorAll('.lbl')) {
    const m0 = lblMeasure(n);
    // уже не влезло (вылезло за край или обрезан растущий текст — длинное имя, длинный адрес) — оставляем как есть;
    // строка с многоточием внизу контейнера (длинное имя клиента) сама не растёт и остальному расти не мешает
    if (m0.some(([e, v, f, k]) => (k === 'text' ? v > f * 0.6 && e.closest(grow) : k === 'box' && v > 1))) continue;
    // имя клиента, телефон и строку «5 приёмов · 1 543 ккал» не разрываем ради крупного шрифта: была одна строка — остаётся одна
    st.push({ n, m0, lo: 1, hi: max, pb: parseFloat(getComputedStyle(n).paddingBottom) || 0,
      keep: [...n.querySelectorAll('.l-name, .l-kc, .l-b')].map((e) => [e, lines(e)]),
      els: [...n.querySelectorAll(grow)].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)]) });
  }
  const worse = (s) => lblMeasure(s.n).some(([, v, f], i) => { const [, v0, f0] = s.m0[i]; return v > (f ? Math.max(0, v0) / f0 * f + 1.5 : Math.max(0, v0) + 1); })
    || s.keep.some(([e, k]) => lines(e) > k);
  const set = (s, g) => { for (const [e, f] of s.els) e.style.fontSize = (f * g).toFixed(2) + 'px'; };
  for (const s of st) s.n.style.paddingBottom = s.pb + slack + 'px';
  // все наклейки сразу: сначала меняем размеры у всех, потом меряем — браузер пересчитывает раскладку один раз за шаг
  for (let i = 0; i < 7; i++) {
    for (const s of st) set(s, (s.lo + s.hi) / 2);
    for (const s of st) { if (worse(s)) s.hi = (s.lo + s.hi) / 2; else s.lo = (s.lo + s.hi) / 2; }
  }
  for (const s of st) { set(s, s.lo); s.n.style.paddingBottom = ''; }
}
let lblRules = [];
function lblCleanup() {
  const sh = [...document.styleSheets].find((t) => (t.href || '').includes('style.css'));
  for (const i of lblRules.sort((a, b) => b - a)) try { sh.deleteRule(i); } catch (_) { /* уже нет */ }
  lblRules = []; document.body.classList.remove('lblprint'); const el = $('#labels'); if (el) el.innerHTML = '';
}
/** Печать через окно браузера: каждая наклейка — отдельная страница размера наклейки. Встроенные стили запрещены (CSP),
    поэтому размер страницы добавляем правилом в таблицу стилей приложения и убираем после печати. */
function printLabels(kind) {
  lblCleanup();
  const x = labelsFor(S.date), html = kind === 'box' ? x.boxes.map((b) => boxLabel(b, x)) : dishLabels(x);
  if (!html.length) { toast('На этот вечер наклеек нет'); return; }
  let el = $('#labels'); if (!el) { el = document.createElement('div'); el.id = 'labels'; el.setAttribute('data-raw', ''); document.body.appendChild(el); } // наклейки — всегда по-русски, на каком бы языке ни была программа
  const w = +x.L.w || 58, h = +x.L.h || 40;
  // невысокая наклейка — адрес и пометки в одну строку, высокая — больше строк; pre — цветной рулон из типографии (win — с окном)
  const roll = x.L.roll || 'plain';
  el.className = [h < 35 ? 'short' : h >= 50 ? 'tall' : '', roll !== 'plain' ? 'pre' : '', roll === 'window' ? 'win' : ''].filter(Boolean).join(' ');
  el.innerHTML = html.join(''); paint(el);
  // в окне цветного рулона места меньше (поля по краям) — шрифт на 5% мельче, иначе длинные названия блюд не влезают
  const fs = (Math.max(5.5, Math.min(10, 7.4 * Math.min(w / 58, h / 40))) * (roll === 'window' ? 0.95 : 1)).toFixed(2);
  const sh = [...document.styleSheets].find((t) => (t.href || '').includes('style.css'));
  lblRules.push(sh.insertRule(`@page { size: ${w}mm ${h}mm; margin: 0 }`, sh.cssRules.length));
  lblRules.push(sh.insertRule(`#labels .lbl { width: ${w}mm; height: ${h}mm; font-size: ${fs}pt }`, sh.cssRules.length));
  // QR — по высоте наклейки: 18 мм на 58×60, 14 мм на 58×40, 12 мм на 58×30; меньше 10 мм телефон уже плохо читает — тогда без него
  const q = Math.min(w * 0.3, h < 35 ? Math.min(12, h - 18) : h < 50 ? 14 : 16);
  lblRules.push(sh.insertRule(q >= 10 ? `#labels { --q: ${q.toFixed(1)}mm }` : '#labels .l-qr { display: none }', sh.cssRules.length));
  lblRules.push(sh.insertRule(`#labels.measure { display: block; position: absolute; left: -10000px; top: 0 }`, sh.cssRules.length));
  // что не влезло (длинное имя, длинный адрес, длинный состав) — ужимаем по шагам
  el.classList.add('measure');
  for (const n of el.querySelectorAll('.lbl')) {
    const over = () => [n, ...n.querySelectorAll('.l-info, .l-mid')].some((e) => e.scrollHeight > e.clientHeight + 1);
    if (over()) n.classList.add('fit1');
    if (over()) n.classList.add('fit2');
    if (over()) n.classList.add('fit3');
  }
  for (const e of el.querySelectorAll('.l-sost')) { // состав не влез целиком — обрезаем по целой строке с «…», а не посередине букв
    if (e.scrollHeight <= e.clientHeight + 1) continue;
    const n = Math.floor((e.clientHeight + 1) / (parseFloat(getComputedStyle(e).lineHeight) || 1e9));
    e.classList.add('c' + Math.max(0, Math.min(n, 5)));
  }
  lblGrow(el, LBL_GROW, 1.6);
  lblGrow(el, '.l-b, .l-addr, .l-sost', 1.5); // строка калорий упёрлась в QR, а место ещё есть — дальше растут телефон и адрес (у контейнера — состав)
  el.classList.remove('measure');
  document.body.classList.add('lblprint');
  window.addEventListener('afterprint', lblCleanup, { once: true });
  window.print();
}

/* ================= Доставка ================= */
function vDelivery() {
  const P = S.date, d = courierFor(P), c = C();
  const collect = sum(d.items, (x) => (x.s.collect || 0));
  const okN = d.items.filter((x) => dget(P, 'ev', x.s.id).status === 'ok').length;
  const rest = d.items.filter((x) => dget(P, 'ev', x.s.id).status !== 'ok');
  const pts = [...new Map(rest.filter((x) => hasGeo(x.c)).map((x) => [x.c.id, x.c])).values()];
  const noGeo = new Set(rest.filter((x) => !hasGeo(x.c)).map((x) => x.c.id)).size;
  const lk = canMarkOn(P) ? '' : ' disabled';
  // 1.65.0: наверху — следующая остановка (первая по маршруту без отметки), дальше остальные, доставленные — внизу свёрнуты.
  // Номер у адреса — его место в маршруте, как на наклейке коробки.
  const card = (x, i, cls) => {
    const e = dget(P, 'ev', x.s.id), cash = x.s.collect || 0, addr = [x.c.district, x.c.addr].filter(Boolean).join(', '), next = cls === 'next';
    const okBtn = `<button class="btn${next ? ' pri big' : ' sm'}${e.status === 'ok' ? ' on' : !next ? ' pri' : ''}" data-act="evst" data-id="${x.s.id}" data-k="ok"${lk}>${ic('check', 's')}Доставлено</button>`;
    return `<div class="stop${cls ? ' ' + cls : ''}${e.status === 'ok' ? ' done' : ''}" data-sid="${x.s.id}"><div class="row"><span class="n">${i + 1}</span><span class="t">${esc(x.c.name)}</span><span class="pill">${PL[x.s.plan].n} · ${x.ds.length} ${plural(x.ds.length, 'день', 'дня', 'дней')}</span>${e.status === 'fail' ? '<span class="pill bad">не доставлено</span>' : ''}</div>
    <div class="ad">${esc(addr || 'адрес не указан')}${x.c.mark ? ` <span class="mute">· ${esc(x.c.mark)}</span>` : ''}</div>
    ${x.c.excl ? `<div><span class="pill warn">без: ${esc(x.c.excl)}</span></div>` : ''}${cash ? `<div><b>Взять наличными: ${money(cash)}</b>${e.cash_accepted ? ' <span class="pill ok">принято в кассу</span>' : ''}</div>` : ''}
    <div class="acts">${x.c.phone ? `<a class="btn sm" href="${esc(telHref(x.c.phone))}">${ic('phone', 's')}Позвонить</a>` : ''}${hasGeo(x.c) ? `<a class="btn sm" href="${esc(yRoute(x.c))}" target="_blank" rel="noopener">${ic('route', 's')}Маршрут</a>` : addr ? `<a class="btn sm" href="${esc(mapHref(addr))}" target="_blank" rel="noopener">${ic('pin', 's')}Карта</a>` : ''}
      ${next ? '' : okBtn}<button class="btn sm${e.status === 'fail' ? ' on' : ''}" data-act="evst" data-id="${x.s.id}" data-k="fail"${lk}>Не дома</button>
      ${cash ? `<button class="btn sm${e.cash ? ' on' : ''}" data-act="evcash" data-id="${x.s.id}" data-k="${cash}"${e.cash_accepted || lk ? ' disabled' : ''}>${e.cash ? 'Деньги у меня' : 'Получил ' + nf(cash)}</button>` : ''}${!hasGeo(x.c) && isOwner() && x.c.id ? `<button class="btn sm" data-act="geosave" data-k="client" data-id="${x.c.id}" data-name="${esc(x.c.name)}">${ic('target', 's')}Я здесь — запомнить точку</button>` : ''}</div>
    ${next ? okBtn : ''}<input data-act="evnote" data-id="${x.s.id}" value="${esc(e.note)}" placeholder="Комментарий для владельца" aria-label="Комментарий"${lk}></div>`;
  };
  const all = d.items.map((x, i) => ({ x, i, st: dget(P, 'ev', x.s.id).status }));
  const nx = all.find((o) => !o.st), todo = all.filter((o) => o.st !== 'ok' && o !== nx), done = all.filter((o) => o.st === 'ok');
  let h = `<div class="head"><div><h1>Доставка · ${esc(fdl(P))}</h1><div class="sub">${d.dates.length ? 'Вечер 19:00–22:00, рационы на ' + esc(d.dates.map(fds).join(' и ')) : 'Вечером по графику доставки нет'}</div></div><div class="row noprint">${pts.length ? `<a class="btn pri" href="${esc(routeAll(pts))}" target="_blank" rel="noopener">${ic('route', 's')}Маршрут по ${pts.length} ${plural(pts.length, 'точке', 'точкам', 'точкам')}</a>` : ''}<button class="btn" data-act="copyroute">${ic('copy', 's')}Маршрут текстом</button></div></div>
  ${nx ? `<h3 class="dlv-h">Следующая</h3>${card(nx.x, nx.i, 'next')}` : ''}<div class="kpis"><div class="kpi main"><b>${okN}${NB}из${NB}${d.items.length}</b><span>адресов доставлено</span></div><div class="kpi"><b>${sum(d.items, (x) => x.ds.length)}</b><span>рационо-дней в сумках</span></div><div class="kpi"><b class="${nf(collect).length > 7 ? 'long' : ''}">${nf(collect)}</b><span>сум собрать наличными</span></div>${isOwner() || S.me.role === 'courier' ? `<div class="kpi"><b>${nf(d.items.length * c.courierRate)}</b><span>сум курьеру по ${nf(c.courierRate)} за адрес</span></div>` : ''}</div>
  ${d.items.length ? `<div class="progress"><i data-w="${d.items.length ? okN / d.items.length * 100 : 0}"></i></div>` : ''}${lockNote(P)}`;
  h += `<h2 class="mt">Вечер: рационы${noGeo && d.items.length ? ` <span class="small mute">· без точки на карте: ${noGeo}</span>` : ''}</h2>`;
  if (d.items.length > 1) h += `<p class="small mute">${hasGeo(c.kitchen) ? 'Порядок — от кухни к ближайшему адресу, от него к следующему ближайшему; адреса без точки — рядом с той же махаллёй.' : `Порядок — от первого адреса к ближайшему следующему.${isOwner() ? ' Укажите точку кухни в <a href="#settings">Настройках</a> — маршрут начнётся от неё.' : ''}`}</p>`;
  if (!d.items.length) return h + '<div class="empty">Адресов нет.</div>';
  if (nx) { /* следующая — уже наверху, под заголовком */ } else if (todo.length) h += '<p class="small mute dlv-h">Все адреса отмечены. Где не застали — позвоните и отметьте ещё раз.</p>';
  else h += '<div class="empty small">Все адреса доставлены — спасибо!</div>';
  if (todo.length) h += `<h3 class="dlv-h">${nx ? 'Дальше' : 'Не доставлено'} · ${todo.length}</h3>${todo.map((o) => card(o.x, o.i, '')).join('')}`;
  if (done.length) h += `<details class="dlv-done"${S.ui.dlvDone ? ' open' : ''}><summary><span>Доставлено · ${done.length}</span>${ic('down', 's gch')}</summary>${done.map((o) => card(o.x, o.i, '')).join('')}</details>`;
  return h;
}
/** Где стояли карточки адресов до отметки: после перерисовки каждая плавно едет на новое место (1.65.0). */
const stopRects = () => new Map([...document.querySelectorAll('.stop[data-sid]')].map((el) => [el.dataset.sid, el.getBoundingClientRect()]));
function stopFlip(old) {
  if (!old || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of document.querySelectorAll('.stop[data-sid]')) {
    const o = old.get(el.dataset.sid), n = el.getBoundingClientRect();
    if (!o || !n.height) continue;
    const dy = o.top - n.top;
    if (Math.abs(dy) > 2) el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/* ================= Деньги ================= */
function vMoney() {
  const M = S.ui.month, m = monthMoney(M), tg = target(M), c = C(), ds = debts();
  const prevM = (x, n) => { let y = +x.slice(0, 4), mo = +x.slice(5, 7) + n; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return y + '-' + pad(mo); };
  const months = [-5, -4, -3, -2, -1, 0].map((n) => prevM(M, n)).map((x) => ({ x, ...monthMoney(x) }));
  const top = Math.max(1, ...months.map((x) => Math.max(x.rev, x.ex)));
  const maxCat = Math.max(1, ...Object.values(m.byCat));
  let h = `<div class="head"><div><h1>Деньги</h1><div class="sub">Выручка — оплаты клиентов по дате оплаты. Прибыль — до оплаты вашего труда.</div></div>
    <div class="row"><button class="iconbtn" data-act="mshift" data-n="-1" aria-label="Предыдущий месяц">${ic('left')}</button><b class="nw">${MONN[+M.slice(5, 7) - 1]} ${M.slice(0, 4)}</b><button class="iconbtn" data-act="mshift" data-n="1" aria-label="Следующий месяц">${ic('right')}</button></div></div>
  <div class="tools"><button class="btn pri" data-act="exp">${ic('plus', 's')}Расход</button><button class="btn" data-act="payin">${ic('plus', 's')}Поступление</button><a class="btn" href="/api/money.csv?month=${M}" download>${ic('download', 's')}CSV за месяц</a></div>
  <div class="kpis"><div class="kpi main"><b>${kamt(m.profit)}</b><span>прибыль${tg ? ' · план ' + mln(tg.profit) : ''}</span></div><div class="kpi"><b>${kamt(m.rev)}</b><span>выручка${tg ? ' · план ' + mln(tg.rev) : ''}</span></div><div class="kpi"><b>${kamt(m.ex)}</b><span>расходы${m.rev ? ' · продукты ' + Math.round((m.byCat['Продукты'] || 0) / m.rev * 100) + '% выручки' : ''}</span></div><div class="kpi"><b>${kamt(m.tax + m.comm)}</b><span>${m.comm ? `налог ${amt(m.tax)} и бассейну ${amt(m.comm)}` : 'налог с оборота'}</span></div></div>
  <section class="card"><header><h2>Выручка и расходы за полгода</h2></header><div class="chart" data-n="6">${months.map((x) => `<div class="col"><div class="bars"><span class="v">${x.rev ? (x.rev / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : ''}</span><i data-h="${x.rev / top * 100}" title="Выручка"></i><i class="e" data-h="${x.ex / top * 100}" title="Расходы"></i></div><span class="lbl">${MONS[+x.x.slice(5, 7) - 1]}</span></div>`).join('')}</div><div class="legend"><span>выручка, млн сум</span><span class="e">расходы</span></div></section>
  ${expAllCard()}
  <div class="cols"><div class="stack"><section class="card"><header><h2>Расходы по статьям</h2></header>${Object.keys(m.byCat).length ? `<div class="meter">${Object.entries(m.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span>${esc(k)}</span><div class="bar ${k === 'Продукты' ? '' : 'amber'}"><i data-w="${v / maxCat * 100}"></i></div><span class="num">${amt(v)}</span>`).join('')}</div>` : '<p class="mute">Расходов за месяц не записано.</p>'}</section>
  <section class="card"><header><h2>Пороги налогов за ${M.slice(0, 4)} год</h2></header><div class="meter"><span>1% до 1 млрд</span><div class="bar ${m.ytd > c.taxThr ? 'red' : ''}"><i data-w="${m.ytd / c.taxThr * 100}"></i></div><span class="num">${mln(m.ytd)}</span><span>НДС с 4,94 млрд</span><div class="bar"><i data-w="${m.ytd / c.vatThr * 100}"></i></div><span class="num">${Math.round(m.ytd / c.vatThr * 100)}%</span></div><p class="note">Оборот с начала года по конец месяца. Сверх 1 млрд в расчёте ${c.taxHigh}%; порядок перехода уточните у бухгалтера.</p></section></div>
  <div class="stack"><section class="card"><header><h2>Должны клиенты</h2></header>${ds.length ? `<ul class="list">${ds.map((d) => `<li><span class="sp"><span class="t">${esc(d.who)}</span> <span class="mute">· ${esc(d.what)}</span></span><span class="num">${money(d.amount)}</span></li>`).join('')}</ul><p class="note"><b>Всего ${money(sum(ds, (d) => d.amount))}</b></p>` : '<p class="mute">Долгов нет.</p>'}</section></div></div>
  <section class="card"><header><h2>Поступления</h2><span class="mute">${money(sum(m.pays, (p) => p.amount))}${m.pr ? ' + витрина ' + money(m.pr) : ''}</span></header>${m.pays.length ? `<ul class="list">${[...m.pays].sort((a, b) => b.date.localeCompare(a.date)).map((p) => `<li><span class="mute nw small dt">${esc(fds(p.date))}</span><span class="sp">${esc(p.who || { sub: 'подписка', order: 'заказ' }[p.kind] || 'прочее')} <span class="mute small">· ${esc(p.method)}</span></span><span class="num">${money(p.amount)}</span><button class="btn sm ghost danger" data-act="cancelpay" data-id="${p.id}">Отменить</button></li>`).join('')}</ul>` : '<p class="mute">Поступлений нет.</p>'}</section>
  <section class="card"><header><h2>Расходы</h2><span class="mute">${money(m.ex)}</span></header>${m.exps.length ? `<ul class="list">${[...m.exps].sort((a, b) => b.date.localeCompare(a.date)).map((e) => `<li><span class="mute nw small dt">${esc(fds(e.date))}</span><span class="sp">${esc(e.cat)}${e.note ? ` <span class="mute small">· ${esc(e.note)}</span>` : ''}</span><span class="num">${money(e.amount)}</span><button class="btn sm ghost danger" data-act="cancelexp" data-id="${e.id}">Отменить</button></li>`).join('')}</ul>` : '<p class="mute">Расходов нет.</p>'}</section>`;
  return h;
}
/** Расходы за всё время (2.2.0): сумма с первой записи, в среднем за месяц, по статьям и по месяцам — независимо от выбранного месяца. */
function expAllCard() {
  const A = S.expAll; if (!A || !A.byMonth.length) return '';
  const total = sum(A.byCat, (x) => x.n), months = A.byMonth.length, top = Math.max(1, ...A.byCat.map((x) => x.n)), topM = Math.max(1, ...A.byMonth.map((x) => x.n));
  const mName = (m) => `${MONN[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
  return `<section class="card expall"><header><h2>Расходы за всё время</h2><b class="num">${money(total)}</b></header>
    <p class="mute small"><span>с ${dd(A.first)} ${MON[mm(A.first)]} ${A.first.slice(0, 4)}</span> · <span>${months} ${plural(months, 'месяц', 'месяца', 'месяцев')}</span> · <span>в среднем</span> ${kamt(Math.round(total / months))} <span>в месяц</span> · <span>${nf(sum(A.byCat, (x) => x.k))} ${plural(sum(A.byCat, (x) => x.k), 'запись', 'записи', 'записей')}</span></p>
    <div class="cols2"><div><h3 class="small mute">По статьям</h3><div class="meter">${A.byCat.map((x) => `<span>${esc(x.cat)}</span><div class="bar ${x.cat === 'Продукты' ? '' : 'amber'}"><i data-w="${x.n / top * 100}"></i></div><span class="num">${amt(x.n)}</span>`).join('')}</div></div>
    <div><h3 class="small mute">По месяцам</h3><div class="meter">${[...A.byMonth].reverse().map((x) => `<span>${esc(mName(x.m))}</span><div class="bar"><i data-w="${x.n / topM * 100}"></i></div><span class="num">${amt(x.n)}</span>`).join('')}</div></div></div></section>`;
}
function expForm() {
  sheet(`<div class="sh"><h2 id="sh-title">Расход</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="exp" data-rid="${uuid()}"><label class="f">Дата<input type="date" name="date" value="${esc(S.data.today)}" required></label>
  <label class="f">Сумма, сум<input name="amount" inputmode="numeric" required placeholder="0"></label>
  <div class="f wide">Статья<div class="seg">${ECAT.map((c2, i) => `<label class="btn sm${i === 0 ? ' on' : ''}"><input type="radio" name="cat" value="${c2}"${i === 0 ? ' checked' : ''} class="vh">${c2}</label>`).join('')}</div></div>
  <label class="f wide">Заметка<input name="note" placeholder="Чорсу: курица, овощи"></label>
  <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Записать</button></div></form>`);
}
function payForm() {
  sheet(`<div class="sh"><h2 id="sh-title">Поступление</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="pay" data-rid="${uuid()}"><label class="f">Дата<input type="date" name="date" value="${esc(S.data.today)}" required></label><label class="f">От кого<input name="who" required></label>
  <label class="f">Сумма, сум<input name="amount" inputmode="numeric" required></label><label class="f">Способ<select name="method">${METHODS.map((m2) => `<option>${m2}</option>`).join('')}</select></label>
  <p class="wide hint">Оплаты подписок записываются сами, когда вы отмечаете их оплаченными. Здесь — всё остальное.</p>
  <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Записать</button></div></form>`);
}

/* ================= Настройки ================= */
let staffCache = null, sysCache = null, smsCache = null, cabCache = null, fitCache = null, tgCache = null;
/* ---------- SMS клиентам: подсказки в настройках ---------- */
const SMS_KIND = { delivery: 'доставка сегодня', renew: 'подписка заканчивается', welcome: 'подписка оформлена', test: 'проверка', code: 'код входа в кабинет' };
const SMS_MAX = 134; // не больше 2 SMS кириллицей (по 67 знаков в каждой части)
const smsTel = () => String(C().sms.phone || (S.me && S.me.phone) || '').replace(/[^\d+]/g, '');
const smsFillC = (text, v) => String(text || '').replace(/\{([а-яё]+)\}/gi, (m, k) => v[k.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();
/** Пример SMS и самая длинная версия (имя 12 букв, «Ritmo Standard», «30, 31 и 1 янв»): она должна уложиться в 2 SMS. */
function smsCheck(text) {
  const ex = smsFillC(text, { имя: 'Нигора', рацион: PL.bal.n, дата: '26 дек', дни: '1 и 2 дек', доставка: '1 дек', телефон: smsTel() });
  const worst = smsFillC(text, { имя: 'Ш'.repeat(12), рацион: 'Ritmo Standard', дата: '26 сен', дни: '30, 31 и 1 янв', доставка: '26 сен', телефон: smsTel() }).length;
  return { ex, worst, ok: worst <= SMS_MAX };
}
function smsPreview(text) {
  const x = smsCheck(text);
  const n = (t) => (t <= 70 ? 1 : Math.ceil(t / 67));
  return `Пример: «${x.ex}» — ${x.ex.length} ${plural(x.ex.length, 'знак', 'знака', 'знаков')}, ${n(x.ex.length)} SMS. С самым длинным именем — до ${x.worst} из ${SMS_MAX}${x.ok ? '' : `: сократите на ${x.worst - SMS_MAX}, иначе не сохранится`}.`;
}
/* SMS на узбекском и английском: латиница без особых знаков — до 306 знаков (2 SMS), кириллица — до 134. */
const SMS_TXL = { uz: 'По-узбекски', en: 'По-английски' };
const smsVarsL = (l) => ({ имя: l === 'uzc' ? 'Ш'.repeat(12) : 'Sh'.repeat(12), рацион: 'Ritmo Standard', дата: l === 'en' ? '26 Sep' : '26-sen', дни: l === 'en' ? '30, 31 and 1 Jan' : '30, 31 va 1-yan', доставка: l === 'en' ? '26 Sep' : '26-sen', телефон: smsTel() });
function smsCheckL(text, lang) {
  const max = (t) => (/[^\x00-\x7F]/.test(t) ? SMS_MAX : 306);
  const lat = smsFillC(text, smsVarsL(lang)).replace(/[‘’ʻʼ`]/g, "'");
  const r = [{ n: lat.length, m: max(lat), l: lang === 'uz' ? 'латиницей' : '' }];
  if (lang === 'uz' && window.RtI18n) r.push({ n: RtI18n.toCyr(smsFillC(text, smsVarsL('uzc'))).length, m: SMS_MAX, l: 'кириллицей' });
  return { ok: r.every((x) => x.n <= x.m), text: 'С самым длинным именем: ' + r.map((x) => `${x.l ? x.l + ' ' : ''}до ${x.n} из ${x.m}${x.n > x.m ? ` — сократите на ${x.n - x.m}` : ''}`).join(', ') + '.' };
}
function smsFields(c) {
  const m = c.sms, hours = (name, v) => `<select name="${name}">${Array.from({ length: 12 }, (_, i) => i + 9).map((h) => `<option value="${h}"${h === +v ? ' selected' : ''}>${h}:00</option>`).join('')}</select>`;
  const tx = (name, k, v) => `<label class="f wide">Текст<textarea name="${name}" data-smsprev="${k}" maxlength="200" rows="3">${esc(v)}</textarea><span class="hint${smsCheck(v).ok ? '' : ' err'}" id="smsprev-${k}">${esc(smsPreview(v))}</span></label>`;
  const def = (smsCache && smsCache.defaults) || {}, langs = (smsCache && smsCache.langs) || {};
  const txl = (k, key, l) => { const own = (m[key].tx || {})[l] || '', ch = smsCheckL(own || (def[key] || {})[l] || '', l); return `<label class="f wide">${SMS_TXL[l]}<textarea name="sms_${k}_${l}" data-smsprev="${k}_${l}" data-smslang="${l}" maxlength="480" rows="3" placeholder="${esc((def[key] || {})[l] || '')}">${esc(own)}</textarea><span class="hint${ch.ok ? '' : ' err'}" id="smsprev-${k}_${l}">${esc(ch.text)}</span></label>`; };
  const nl = Object.entries(langs).filter(([, n]) => n).map(([l, n]) => `${({ uz: 'узбекский (латиница)', uzc: 'узбекский (кириллица)', en: 'английский' })[l] || l} — ${n}`).join(', ');
  return `<header class="wide"><h2>SMS-оповещения клиентов</h2></header>
    <label class="chk wide"><input type="checkbox" name="sms_on"${m.on ? ' checked' : ''}> Отправлять SMS клиентам (с 9:00 до 21:00, каждое — один раз)</label>
    <label class="f">Телефон для ответа<input name="sms_phone" value="${esc(m.phone)}" placeholder="${esc((S.me && S.me.phone) || '+998 90 123 45 67')}"><span class="hint">Подставляется вместо {телефон}; пусто — ваш номер</span></label>
    <p class="wide hint">В текстах можно писать {имя}, {рацион}, {дата} — последний день подписки, {дни} — дни питания в доставке, {доставка} — дата первой доставки, {телефон}. Каждое сообщение — не больше 2 SMS (134 знака кириллицей; до 70 знаков — одно SMS, вдвое дешевле). Программа проверяет текст с самым длинным именем и не сохранит длиннее.</p>
    <label class="chk wide"><input type="checkbox" name="sms_d_on"${m.delivery.on ? ' checked' : ''}> <span><b>Доставка сегодня вечером</b> — в дни доставки</span></label>
    <label class="f">Во сколько${hours('sms_d_h', m.delivery.hour)}</label>${tx('sms_d_t', 'd', m.delivery.text)}
    <label class="chk wide"><input type="checkbox" name="sms_r_on"${m.renew.on ? ' checked' : ''}> <span><b>Подписка заканчивается</b> — кроме пробных и уже продливших</span></label>
    <label class="f">За сколько дней питания<select name="sms_r_d">${[1, 2, 3, 4, 5].map((d) => `<option value="${d}"${d === +m.renew.days ? ' selected' : ''}>${d}</option>`).join('')}</select></label>
    <label class="f">Во сколько${hours('sms_r_h', m.renew.hour)}</label>${tx('sms_r_t', 'r', m.renew.text)}
    <label class="chk wide"><input type="checkbox" name="sms_w_on"${m.welcome.on ? ' checked' : ''}> <span><b>Подписка оформлена</b> — в течение суток после оформления или продления</span></label>${tx('sms_w_t', 'w', m.welcome.text)}
    <details class="wide smsl"><summary>Тексты на узбекском и английском${nl ? ` <span class="small mute">· клиентов: ${esc(nl)}</span>` : ''}</summary>
      <p class="hint">Клиент получает SMS на языке, который выбрал в кабинете (или который вы указали в его карточке). Пустое поле — стандартный текст, он показан серым. Узбекский пишите латиницей — клиентам на кириллице программа перепишет сама. Подстановки те же: {имя}, {рацион}, {дата}, {дни}, {доставка}, {телефон}.</p>
      <h3>Доставка сегодня вечером</h3>${txl('d', 'delivery', 'uz')}${txl('d', 'delivery', 'en')}
      <h3>Подписка заканчивается</h3>${txl('r', 'renew', 'uz')}${txl('r', 'renew', 'en')}
      <h3>Подписка оформлена</h3>${txl('w', 'welcome', 'uz')}${txl('w', 'welcome', 'en')}
    </details>`;
}
/** Настройки кабинета клиента (в общей форме настроек). */
function cabFields(c) {
  const k = c.cabinet || {};
  return `<header class="wide"><h2>Кабинет клиента</h2></header>
    <label class="chk wide"><input type="checkbox" name="cab_on"${k.on !== false ? ' checked' : ''}> <span><b>Кабинет открыт</b> — клиенты входят по коду из SMS, видят подписку, записывают вес, покупают и оплачивают</span></label>
    <label class="chk wide"><input type="checkbox" name="cab_signup"${k.signup !== false ? ' checked' : ''}> <span>Новые клиенты могут зарегистрироваться сами (имя и адрес) и купить подписку</span></label>
    <label class="chk wide"><input type="checkbox" name="cab_cash"${k.cash ? ' checked' : ''}> <span>При покупке в кабинете можно выбрать «оплачу курьеру наличными»</span></label>
    <label class="f">Заказ на завтра — до${'<select name="cab_cutoff">' + Array.from({ length: 11 }, (_, i) => i + 10).map((h) => `<option value="${h}"${h === +(k.cutoff || 15) ? ' selected' : ''}>${h}:00</option>`).join('') + '</select>'}<span class="hint">Позже — первый день не раньше, чем через день: кухня готовит на вечер днём</span></label>`;
}
/** Соцсети для сайта (в общей форме настроек). */
function socialFields(c) {
  const s = c.social || {};
  return `<header class="wide"><h2>Сайт: соцсети</h2></header>
    <label class="f">Instagram<input name="soc_ig" value="${esc(s.instagram || '')}" placeholder="ritmo_uz" autocomplete="off" spellcheck="false"><span class="hint">Имя аккаунта, можно с @ или ссылкой. Пусто — на сайте Instagram не показываем</span></label>
    <label class="f">Telegram-канал<input name="soc_tg" value="${esc(s.telegram || '')}" placeholder="ritmo_uz" autocomplete="off" spellcheck="false"><span class="hint">Имя канала, можно с @ или ссылкой. Кнопка «Написать в Telegram» на сайте открывает чат с номером «Телефон для ответа» из SMS — этот же номер показан на сайте</span></label>`;
}
/** Политика конфиденциальности: кто оператор персональных данных — показывается в разделе 1 политики на сайте и в кабинете. */
function legalFields(c) {
  const g = c.legal || {};
  return `<header class="wide"><h2>Политика конфиденциальности</h2><a class="btn sm" href="/privacy" target="_blank" rel="noopener">${ic('send', 's')}Открыть</a></header>
    <label class="f wide">Оператор данных — ИП или ООО<input name="lg_name" value="${esc(g.name || '')}" placeholder="ИП Иванов Иван Иванович" autocomplete="off"><span class="hint">Как в свидетельстве о регистрации. Если пусто, в политике будет указан сервис Ritmo, Наманган.</span></label>
    <label class="f">ИНН или ПИНФЛ<input name="lg_inn" value="${esc(g.inn || '')}" inputmode="numeric" autocomplete="off"></label>
    <label class="f">E-mail для вопросов о данных<input name="lg_email" type="email" value="${esc(g.email || '')}" autocomplete="off" spellcheck="false"></label>
    <label class="f wide">Юридический адрес<input name="lg_addr" value="${esc(g.addr || '')}" autocomplete="off"></label>
    <p class="wide hint">Политика открыта на сайте (ritmo-food.uz/privacy) и в кабинете клиента. Клиент соглашается с ней, когда входит в кабинет. Телефон для связи — тот же, что на сайте.</p>`;
}
/** Карточка «Кабинет клиента»: ссылка, кто пользуется, подключение Payme и Click, онлайн-заказы. */
function cabCard() {
  const x = cabCache;
  if (!x) return '<section class="card"><header><h2>Кабинет клиента</h2></header><p class="mute">Загружаю…</p></section>';
  const ST = { new: ['', 'не оплачен'], paid: ['ok', 'оплачен'], cash: ['warn', 'курьеру'], cancelled: ['', 'отменён'] };
  const pv = (ok, name, how, on = 'подключено', off = 'не подключено') => `<li><span class="sp"><b>${name}</b><br><span class="small">${how}</span></span><span class="pill ${ok ? 'ok' : ''}">${ok ? on : off}</span></li>`;
  return `<section class="card"><header><h2>Кабинет клиента</h2><a class="btn sm" href="${esc(x.url.replace(/\/?$/, '/my'))}" target="_blank" rel="noopener">${ic('send', 's')}Открыть</a></header>
    <p>Ссылка для клиентов: <b>${esc(x.url)}</b> — отправьте её в Telegram, добавьте в Instagram и на наклейки. Заходили в кабинет: ${nf(x.users)} ${plural(x.users, 'клиент', 'клиента', 'клиентов')}, push включили: ${nf(x.push)}.</p>
    ${x.sms === 'test' ? '<div class="warnbox">Вход в кабинет — по коду из SMS. Пока Eskiz не подключён, коды не уходят клиентам (их видно в журнале SMS выше) — не раздавайте ссылку до подключения.</div>' : ''}
    <ul class="list">
      ${pv(x.pay.payme.ready, `Payme${x.pay.payme.test ? ' · тестовая касса' : ''}`, `Railway → Variables: <b>PP_PAYME_ID</b> (ID кассы) и <b>PP_PAYME_KEY</b> (ключ). В кабинете Payme Business укажите адрес <b>${esc(x.pay.payme.url)}</b> и поле заказа <b>${esc(x.pay.payme.account)}</b>.`)}
      ${pv(x.pay.click.ready, 'Click', `Railway → Variables: <b>PP_CLICK_SERVICE_ID</b>, <b>PP_CLICK_MERCHANT_ID</b>, <b>PP_CLICK_SECRET</b>. В кабинете Click укажите Prepare: <b>${esc(x.pay.click.prepare)}</b>, Complete: <b>${esc(x.pay.click.complete)}</b>.`)}
      ${pv(x.pay.cash.ready, 'Наличными курьеру', 'Включается галочкой в настройках выше, в разделе «Кабинет клиента».', 'включено', 'выключено')}
    </ul>
    ${x.checkouts.length ? `<h3>Онлайн-заказы</h3><ul class="list">${x.checkouts.map((k) => { const [cls, t] = ST[k.status] || ['', k.status]; return `<li><span class="sp"><span class="t">№${k.no} · ${esc(k.name)}</span><br><span class="small mute">${esc(k.plan)} · ${k.days} ${plural(k.days, 'день', 'дня', 'дней')} с ${esc(fds(k.start))} · ${esc(k.provider === 'cash' ? 'наличные' : k.provider === 'payme' ? 'Payme' : k.provider === 'click' ? 'Click' : k.provider)}</span></span><b class="num">${money(k.amount)}</b><span class="pill ${cls}">${esc(t)}</span></li>`; }).join('')}</ul>` : ''}
  </section>`;
}
/** Карточка «Фитнес-трекер»: кто пользуется трекером в кабинете, у кого нет подписки, и предложение им — в «Новости» и push. */
function fitCard() {
  const x = fitCache;
  if (!x) return '<section class="card"><header><h2>Фитнес-трекер</h2></header><p class="mute">Загружаю…</p></section>';
  const SUB = { on: ['ok', 'подписка'], was: ['warn', 'была подписка'], none: ['', 'без подписки'] };
  const G = { lose: 'похудеть', keep: 'держать вес', gain: 'набрать массу' };
  return `<section class="card"><header><h2>Фитнес-трекер</h2></header>
    <p>В кабинете клиента: норма калорий и белка, дневник еды, вес и обхваты, тренировки. Пользуются: <b>${nf(x.total)}</b> · без подписки: <b>${nf(x.nosub)}</b> · что-то записали за неделю: <b>${nf(x.active)}</b>.</p>
    ${x.list.length ? `<ul class="list scrollbox">${x.list.map((u) => { const [cls, t] = SUB[u.sub] || SUB.none; return `<li><span class="sp"><span class="t">${esc(u.name)}</span> <span class="small mute">· ${esc(u.phone)}</span><br>
      <span class="small mute">${G[u.goal] ? `${G[u.goal]} · ` : ''}еда записана ${u.days7} из 7 дней · последняя запись ${esc(fd(u.last.slice(0, 10)))}${u.push ? ' · push включён' : ''}</span></span><span class="pill ${cls}">${t}</span></li>`; }).join('')}</ul>`
    : '<p class="mute">Пока никто не начал трекер. Ссылка — та же, что у кабинета: новый человек при входе выбирает «Только фитнес-трекер», адрес не нужен.</p>'}
    <h3>Предложение</h3><p class="small mute">Уйдёт в «Новости» кабинета и push на телефон тем, кто включил уведомления. Например, скидка на первую неделю питания.</p>
    <form class="form" data-form="fitoffer"><label class="f wide">Заголовок<input name="title" maxlength="80" required placeholder="Неделя питания со скидкой 15%"></label>
      <label class="f wide">Текст<textarea name="body" rows="3" maxlength="400" required placeholder="Трекер уже посчитал вашу норму — Ritmo привезёт рацион ровно под неё. Скидка до воскресенья, оформить — в разделе «Купить»."></textarea></label>
      <label class="f">Кому<select name="to"><option value="nosub">Без подписки (${nf(x.nosub)})</option><option value="all">Всем в трекере (${nf(x.total)})</option></select></label>
      <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit"${x.total ? '' : ' disabled'}>${ic('send', 's')}Отправить</button></div></form>
  </section>`;
}
function smsCard() {
  const x = smsCache, st = { sent: ['ok', 'отправлено'], test: ['info', 'тест — не отправлено'], error: ['bad', 'ошибка'], sending: ['', 'отправляется'] };
  const when = (iso) => new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const head = !x ? '<p class="mute">Загружаю…</p>' : x.mode === 'test'
    ? `<div class="warnbox"><b>Тестовый режим.</b> Шлюз Eskiz не подключён: SMS пишутся в журнал ниже, но клиентам не уходят. Чтобы подключить: зарегистрируйтесь на eskiz.uz и пополните баланс, затем в Railway → сервис → Variables добавьте <b>PP_SMS_EMAIL</b> и <b>PP_SMS_PASSWORD</b> — логин и пароль кабинета Eskiz (и <b>PP_SMS_FROM</b>, если Eskiz выдаст своё имя отправителя). Тексты SMS Eskiz проверяет: отправьте их на модерацию в кабинете; пока аккаунт в тестовом статусе, уходит только «Это тест от Eskiz».</div>`
    : `<p>Подключено к Eskiz · отправитель ${esc(x.from)}${x.balance != null ? ` · на счёте ${esc(nf(x.balance))}` : ''}${x.balanceError ? ` · <span class="err">${esc(x.balanceError)}</span>` : ''}</p>`;
  const log = x && x.log.length ? `${x.log.length > 5 ? `<p class="small mute">Последние ${x.log.length} SMS, новые сверху — список прокручивается.</p>` : ''}<ul class="list scrollbox">${x.log.map((l) => { const [cls, t] = st[l.status] || ['', l.status]; return `<li><span class="sp"><span class="small mute">${esc(when(l.created_at))} · ${esc(SMS_KIND[l.kind] || l.kind)} · ${esc(l.name || l.phone)}</span><br><span class="small">${esc(l.text)}</span>${l.error ? `<br><span class="small err">${esc(l.error)}</span>` : ''}</span><span class="pill ${cls}">${esc(t)}</span></li>`; }).join('')}</ul>` : x ? '<p class="mute">SMS ещё не отправлялись.</p>' : '';
  return `<section class="card"><header><h2>SMS: подключение и журнал</h2><button class="btn sm" data-act="smstest">${ic('send', 's')}Проверить на мой номер</button></header>${head}${log}</section>`;
}
/* ---- 2.7.0: итоги дня в Telegram — бот владельца (server/tg.js) ---- */
const TG_LANG = { ru: 'русский', uz: 'узбекский', uzc: 'узбекский, кириллица', en: 'английский' };
let tgWait = null;
function tgCard() {
  const x = tgCache;
  const head = `<header><h2>Сводка в Telegram</h2>${x && x.on && x.bot ? `<button class="btn sm pri" data-act="tglink">${ic('send', 's')}Подключить Telegram</button>` : ''}</header>`;
  const intro = '<p>Каждый вечер бот присылает итоги дня: деньги, доставку, клиентов и план на завтра. Имён клиентов в сообщении нет — только числа и суммы.</p>';
  if (!x) return `<section class="card">${head}<p class="mute">Загружаю…</p></section>`;
  if (!x.on) {
    return `<section class="card">${head}${intro}<div class="warnbox"><b>Бот ещё не подключён.</b><ol class="tgsteps">
      <li>В Telegram откройте @BotFather, отправьте /newbot и придумайте имя и ник бота, например ritmo_svodka_bot.</li>
      <li>BotFather пришлёт ключ вида 123456789:AA… — скопируйте его.</li>
      <li>В Railway → сервис → Variables добавьте PP_TG_TOKEN со значением ключа.</li>
      <li>После перезапуска сервера обновите эту страницу — появится кнопка «Подключить Telegram».</li></ol></div></section>`;
  }
  const bad = x.error || x.pollError;
  const list = x.chats.length
    ? `<ul class="list">${x.chats.map((c) => `<li><span class="sp"><span class="t" data-raw>${esc(c.title)}</span> <span class="small mute">· ${c.kind === 'group' ? 'группа' : 'личный чат'} · ${esc(TG_LANG[c.lang] || c.lang)} · подключён ${esc(fds(bizDay(c.created_at)))}</span>${c.last_error ? `<br><span class="small err" data-raw>${esc(c.last_error)}</span>` : ''}</span><button class="btn sm" data-act="tgdel" data-id="${esc(c.id)}">Отключить</button></li>`).join('')}</ul>`
    : '<p class="mute">Пока никто не подключён. Нажмите «Подключить Telegram» и в открывшемся чате нажмите «Старт».</p>';
  return `<section class="card">${head}${intro}
    ${x.bot ? `<p>Бот <b data-raw>@${esc(x.bot)}</b></p>` : ''}${bad ? `<p class="err">Telegram: <span data-raw>${esc(bad)}</span></p>` : ''}
    ${list}
    <div class="row mt tgrow"><label class="f">Время сводки<select data-chg="tgat">${x.times.map((t) => `<option value="${t}"${t === x.at ? ' selected' : ''}>${t}</option>`).join('')}</select><span class="hint">по Ташкенту, после доставки</span></label>
    ${x.chats.length ? `<button class="btn" data-act="tgsend">${ic('send', 's')}Прислать сейчас</button>` : ''}</div>
    <p class="small mute">${x.last ? `Последняя вечерняя сводка: ${esc(fds(x.last))}` : 'Вечерняя сводка ещё не отправлялась'}</p>
    <p class="note">В чате с ботом можно написать /today — пришлёт итоги на эту минуту, /stop — отключит сводку.</p></section>`;
}
/** Окно подключения: ссылка на бота и ожидание «Старт» — страница каждые 3 секунды спрашивает сервер. */
function tgLinkSheet(r) {
  sheet(`<div class="sh"><div><h2 id="sh-title">Подключить Telegram</h2><div class="sub">Ссылка действует ${r.mins} минут</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <p>Откройте бота и нажмите «Старт» — эта страница сама увидит подключение.</p>
  <div class="row mt"><a class="btn pri" href="${esc(r.url)}" target="_blank" rel="noopener">${ic('send', 's')}Открыть в Telegram</a></div>
  <p class="small mute mt">Чтобы сводку видел и партнёр, создайте с ним группу в Telegram и добавьте туда бота этой кнопкой:</p>
  <div class="row"><a class="btn" href="${esc(r.group)}" target="_blank" rel="noopener">Добавить в группу</a></div>
  <p class="small mute mt">Жду подключения…</p>`, { tg: true });
  tgPoll(Date.now() + r.mins * 60000);
}
function tgPoll(until) {
  clearTimeout(tgWait);
  tgWait = setTimeout(async () => {
    if (!sheetCtx.tg || Date.now() > until) return;
    try {
      const r = await api('POST', '/api/tg/check', {});
      tgCache = r;
      if (!r.pending) { closeSheet(); toast('Telegram подключён'); render(true); return; }
    } catch (_) { /* нет связи — спросим ещё раз */ }
    tgPoll(until);
  }, 3000);
}
/* ---- график доставки: для каждого дня питания — вечер, когда его привозят ---- */
const back = (w, n) => (w - n + 7) % 7;
function dlvMapFromCfg(c) { const m = {}; for (const r of c.delivery || []) for (const w of r.days) m[w] = r.eve; return m; }
function dlvDefault(w, work) { for (let n = 1; n <= 3; n++) if (work.includes(back(w, n))) return back(w, n); return back(w, 1); }
function dlvPreset(kind, work) {
  const m = {}, P = { 2: 1, 3: 1, 4: 3, 5: 3, 6: 5, 1: 6 };
  for (const w of work) m[w] = kind === 'plan' && P[w] !== undefined && work.includes(P[w]) ? P[w] : kind === 'daily' ? (back(w, 1) === 0 ? back(w, 2) : back(w, 1)) : dlvDefault(w, work);
  return m;
}
function dlvRows(work, m) {
  const days = W7.filter((w) => work.includes(w));
  if (!days.length) return '<p class="hint warn-t">Отметьте дни питания выше.</p>';
  const rows = days.map((w) => {
    const cur = m[w] !== undefined && (w - m[w] + 7) % 7 >= 1 && (w - m[w] + 7) % 7 <= 3 ? m[w] : dlvDefault(w, work);
    const opts = [1, 2, 3].map((n) => { const e = back(w, n), on = e === cur; return `<label class="btn sm${on ? ' on' : ''}"><input type="radio" class="vh" name="dv_${w}" value="${e}"${on ? ' checked' : ''}>${WD[e]} вечером<span class="hint">${n === 1 ? 'накануне' : n === 2 ? 'за 2 дня' : 'за 3 дня'}</span>${work.includes(e) ? '' : '<span class="hint warn-t">выходной</span>'}</label>`; }).join('');
    return `<div class="dlv-row"><span class="dlv-day">Питание <b>${WDV[w]}</b></span><div class="seg" role="radiogroup" aria-label="Доставка на ${WDS[w]}">${opts}</div></div>`;
  }).join('');
  const by = new Map(); for (const w of days) { const e = m[w] !== undefined ? m[w] : dlvDefault(w, work); if (!by.has(e)) by.set(e, []); by.get(e).push(w); }
  const trips = W7.filter((e) => by.has(e));
  const far = days.filter((w) => (w - (m[w] ?? dlvDefault(w, work)) + 7) % 7 === 3);
  const off = trips.filter((e) => !work.includes(e));
  return `<div class="dlv">${rows}</div>
    <div class="dlv-sum"><b>Курьер выезжает ${trips.length} ${plural(trips.length, 'раз', 'раза', 'раз')} в неделю:</b> ${trips.map((e) => `<span class="nw"><b>${WD[e]}</b> → ${by.get(e).sort((a, b) => back(a, e) - back(b, e)).map((w) => WD[w]).join(', ')}</span>`).join(' · ')}</div>
    ${far.length ? `<p class="hint warn-t">За 3 дня привозим питание на ${far.map((w) => WD[w]).join(', ')} — уточните в СЭС срок хранения.</p>` : ''}${off.length ? `<p class="hint warn-t">Кухня и курьер работают в выходной: ${off.map((e) => WD[e]).join(', ')}.</p>` : ''}`;
}
/** Новый график ещё не начался: дни до него везём по прежнему — их уже отвезли или везут сегодня. */
function dlvSwitchNote(c) {
  const p = (c.dlvPast || []).filter((x) => x.until > S.data.today).pop();
  return p ? `<p class="hint">Новый график — с питания на ${esc(fd(p.until))}. Дни раньше везём по прежнему графику: их уже отвезли или везут сегодня, второй раз не повезём.</p>` : '';
}
function dlvBody(fdat) {
  const work = W7.filter((w) => fdat['w_' + w]), by = new Map();
  for (const w of work) { const e = fdat['dv_' + w] !== undefined ? +fdat['dv_' + w] : dlvDefault(w, work); if (!by.has(e)) by.set(e, []); by.get(e).push(w); }
  return [...by].map(([eve, days]) => ({ eve, days }));
}
function dlvRefresh(f, preset) {
  const box = f && $('[data-dlv]', f); if (!box) return;
  const work = W7.filter((w) => f.elements['w_' + w] && f.elements['w_' + w].checked);
  let m = {};
  if (preset) m = dlvPreset(preset, work);
  else for (const w of work) { const r = f.querySelector(`input[name="dv_${w}"]:checked`); m[w] = r ? +r.value : dlvDefault(w, work); }
  box.innerHTML = dlvRows(work, m);
}
/* «Настройки» по разделам (меньше вариантов на экране сразу): открыт «Основное», остальные — по нажатию.
   Какие разделы открыты — помним, чтобы перерисовка экрана (подгрузились команда, копии) их не закрывала. */
const grpOpen = new Set(['main']);
const grpAttr = (k) => (grpOpen.has(k) ? ' open' : '');
document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.matches && d.matches('details.grp[data-g]')) { if (d.open) grpOpen.add(d.dataset.g); else grpOpen.delete(d.dataset.g); } }, true);
// поле с ошибкой в закрытом разделе: открыть раздел, чтобы браузер мог показать подсказку
document.addEventListener('invalid', (e) => { const d = e.target.closest && e.target.closest('details'); if (d && !d.open) d.open = true; }, true);
function vSettings() {
  const c = C();
  if (!staffCache) { api('GET', '/api/staff').then((r) => { staffCache = r; render(true); }).catch(() => {}); }
  if (!sysCache) { api('GET', '/api/system').then((r) => { sysCache = r; render(true); }).catch(() => {}); }
  if (!smsCache) { api('GET', '/api/sms').then((r) => { smsCache = r; render(true); }).catch(() => {}); }
  if (!cabCache) { api('GET', '/api/cabinet').then((r) => { cabCache = r; render(true); }).catch(() => {}); }
  if (!fitCache) { api('GET', '/api/fit/users').then((r) => { fitCache = r; render(true); }).catch(() => {}); }
  if (!tgCache) { api('GET', '/api/tg').then((r) => { tgCache = r; render(true); }).catch(() => {}); }
  const pr = S.data.menu.prices;
  return `<div class="head"><div><h1>Настройки</h1><div class="sub">Цены, график, команда и резервные копии</div></div></div>
  <form class="card form" data-form="cfg">
    <details class="wide grp" data-g="main"${grpAttr('main')}><summary><span class="sp"><b>Основное</b><span class="hint">Название, цикл меню, вариант плана</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    <label class="f">Название бизнеса<input name="brand" value="${esc(c.brand)}"></label>
    <label class="f">Вариант плана для сравнения<select name="variant"><option value="A"${c.variant === 'A' ? ' selected' : ''}>A — цех, 120 млн</option><option value="B"${c.variant === 'B' ? ' selected' : ''}>B — кухня, 78 млн</option></select></label>
    <label class="f">Первый день цикла меню<input type="date" name="menuStart" value="${esc(c.menuStart)}"></label>
    </div></details>
    <details class="wide grp" data-g="prices"${grpAttr('prices')}><summary><span class="sp"><b>Цены и рационы</b><span class="hint">Цены, скидки за срок, калорийность, закупка</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    <header class="wide"><h2>Цены, сум</h2></header>
    ${PKS.map((k) => [k, PL[k].n + ', день']).map(([k, n]) => `<label class="f">${esc(n)}<input name="p_${k}" inputmode="numeric" value="${esc(nf(c.prices[k]))}"></label>`).join('')}
    <header class="wide"><h2>Скидки за срок</h2></header>
    <label class="f">Пробные 2 дня, %<input name="trialPct" inputmode="decimal" value="${esc(kx(c.trialPct))}"><span class="hint">Один раз на клиента. Сейчас «${PL.bal.n}» — ${esc(nf(subPrice('bal', 2, true)))} сум за 2 дня</span></label>
    ${['6', '12', '24'].map((d) => `<label class="f">Скидка за ${d} ${plural(+d, 'день', 'дня', 'дней')}, %<input name="d_${d}" inputmode="decimal" value="${esc(kx(c.disc[d]))}"><span class="hint">«${PL.bal.n}» — ${esc(nf(Math.round(subPrice('bal', +d) / +d / 100) * 100))} сум за день</span></label>`).join('')}
    <p class="wide hint">Чем длиннее подписка, тем дешевле день — так клиенты берут месяц, а не неделю. Если месячная скидка не даёт больше продлений за 2–3 месяца, верните прежние 3/5/8%.</p>
    <header class="wide"><h2>Калорийность рационов, ккал в день</h2></header>
    ${PKS.map((k) => `<label class="f">${esc(PL[k].n)}<input name="k_${k}" inputmode="numeric" value="${esc(nf(c.kcal[k]))}"></label>`).join('')}
    <p class="wide hint">${esc(kcalHint())}</p>
    <details class="wide"><summary><b>Цены продуктов для закупки, сум за кг</b></summary><div class="form mt">${Object.keys(pr).sort((a, b) => a.localeCompare(b, 'ru')).map((n) => `<label class="f">${esc(n)}<input name="ing_${esc(n)}" inputmode="numeric" value="${esc(nf(pr[n]))}"></label>`).join('')}</div></details>
    </div></details>
    <details class="wide grp" data-g="dlv"${grpAttr('dlv')}><summary><span class="sp"><b>Доставка</b><span class="hint">Дни питания, когда привозим, точка кухни, оплата курьеру</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    <div class="f wide">Дни питания — когда клиенты едят наши рационы<div class="seg week">${W7.map((w) => `<label class="btn sm tog"><input type="checkbox" class="vh" name="w_${w}"${c.workdays.includes(w) ? ' checked' : ''}>${WD[w]}</label>`).join('')}</div></div>
    <div class="f wide">Когда привозим каждый день питания
      <div class="seg dlv-presets"><span class="hint">Быстро:</span><button type="button" class="btn sm" data-act="dlvpreset" data-k="plan">Через день — сразу на 2 дня</button><button type="button" class="btn sm" data-act="dlvpreset" data-k="daily">Каждый вечер, кроме воскресенья</button></div>
      <div data-dlv>${dlvRows(c.workdays, dlvMapFromCfg(c))}</div>${dlvSwitchNote(c)}</div>
    <label class="f">Курьеру за адрес<input name="courierRate" inputmode="numeric" value="${esc(nf(c.courierRate))}"></label>
    ${geoField(c.kitchen || {}, 'kitchen')}
    </div></details>
    <details class="wide grp" data-g="label"${grpAttr('label')}><summary><span class="sp"><b>Наклейки</b><span class="hint">Размер, срок годности, QR-код, рулон</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    <label class="f">Ширина наклейки, мм<input name="lw" inputmode="numeric" value="${esc(nf(c.label.w))}"></label>
    <label class="f">Высота наклейки, мм<input name="lh" inputmode="numeric" value="${esc(nf(c.label.h))}"></label>
    <label class="f">Срок годности, часов<input name="lshelf" inputmode="numeric" value="${esc(nf(c.label.shelf))}"><span class="hint">«Годен до» = день готовки + этот срок, округлённо до дня</span></label>
    <label class="f">Условия хранения<input name="lstore" value="${esc(c.label.store)}"></label>
    <label class="chk wide"><input type="checkbox" name="lqr"${c.label.qr !== false ? ' checked' : ''}> <span><b>QR-код на кабинет</b> на наклейках коробок — клиент наводит камеру и попадает в личный кабинет</span></label>
    <label class="f wide">Рулон наклеек<select name="lroll">${[['plain', 'Белый, без печати'], ['band', 'Из типографии: зелёная полоса сверху'], ['window', 'Из типографии: зелёный, с белым окном']].map(([k, n]) => `<option value="${k}"${(c.label.roll || 'plain') === k ? ' selected' : ''}>${n}</option>`).join('')}</select><span class="hint">На цветном рулоне логотип уже напечатан — программа его не печатает и оставляет место под цвет: сверху 9,5 мм, а у окна ещё и поля по краям (шрифт чуть мельче). Печать — чёрным, как обычно</span></label>
    <p class="wide hint">Подойдёт любой термопринтер этикеток с драйвером для Windows или macOS, например Xprinter XP-365B. В драйвере создайте размер бумаги таким же, как здесь. Срок годности и условия хранения уточните по СанПиН для готовых блюд.</p>
    </div></details>
    <details class="wide grp" data-g="sms"${grpAttr('sms')}><summary><span class="sp"><b>SMS клиентам</b><span class="hint">Доставка, продление, приветствие</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    ${smsFields(c)}
    </div></details>
    <details class="wide grp" data-g="cab"${grpAttr('cab')}><summary><span class="sp"><b>Кабинет клиента</b><span class="hint">Вход, оплата наличными, заказ на завтра</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    ${cabFields(c)}
    </div></details>
    <details class="wide grp" data-g="site"${grpAttr('site')}><summary><span class="sp"><b>Сайт и документы</b><span class="hint">Соцсети, политика конфиденциальности</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    ${socialFields(c)}
    ${legalFields(c)}
    </div></details>
    <details class="wide grp" data-g="money"${grpAttr('money')}><summary><span class="sp"><b>Деньги и налоги</b><span class="hint">Налоги с оборота</span></span>${ic('down', 's gch')}</summary><div class="form grpb">
    <label class="f">Налог до 1 млрд, %<input name="taxLow" inputmode="decimal" value="${c.taxLow}"></label>
    <label class="f">Налог сверх 1 млрд, %<input name="taxHigh" inputmode="decimal" value="${c.taxHigh}"></label>
    </div></details>
    <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить настройки</button></div></form>
  ${smsCard()}
  ${tgCard()}
  ${cabCard()}
  ${fitCard()}
  <section class="card"><header><h2>Команда</h2><button class="btn sm pri" data-act="staffnew">${ic('plus', 's')}Сотрудник</button></header>
    ${staffCache ? `<ul class="list">${staffCache.map((s) => `<li><span class="ava">${esc(initials(s.name))}</span><span class="sp"><span class="t">${esc(s.name)}</span> <span class="mute small">· ${esc(ROLE[s.role])} · ${esc(s.phone)}</span>${!s.is_active ? ' <span class="pill">отключён</span>' : ''}${s.must_change_password ? ' <span class="pill warn">временный пароль</span>' : ''}</span><button class="btn sm" data-act="staffedit" data-id="${s.id}">Изменить</button>${s.role !== 'owner' ? `<button class="btn sm" data-act="staffpw" data-id="${s.id}">Новый пароль</button>` : ''}</li>`).join('')}</ul>` : '<p class="mute">Загружаю…</p>'}
    <p class="note">Повар и курьер входят по своему телефону и паролю, аккаунты Claude, Railway или GitHub им не нужны. Повар видит кухню и витрину, курьер — маршрут и витрину; деньги видите только вы.</p></section>
  <section class="card"><header><h2>Резервные копии и выгрузка</h2><button class="btn sm" data-act="backup">Создать копию сейчас</button></header>
    ${sysCache ? `<p>${sysCache.backup.status === 'ok' ? `Последняя копия: ${esc(new Date(sysCache.backup.last_ok_at).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }))}` : sysCache.backup.status === 'failed' ? `<span class="err">Ошибка копирования: ${esc(sysCache.backup.last_error || '')}</span>` : 'Копий ещё не было.'}</p>
    ${sysCache.backups.length ? `<ul class="list">${sysCache.backups.slice(0, 8).map((b) => `<li><span class="sp small">${esc(b.name)}</span><span class="mute small">${(b.size / 1024).toFixed(0)} КБ</span><a class="btn sm" href="/api/system/backups/${encodeURIComponent(b.name)}" download>${ic('download', 's')}Скачать</a></li>`).join('')}</ul>` : ''}` : '<p class="mute">Загружаю…</p>'}
    <div class="row mt"><a class="btn" href="/api/export.json" download>${ic('download', 's')}Все данные в JSON</a></div>
    <p class="note">Копия делается каждый день после 03:00, хранятся 7 последних. Копии старше 90 дней удаляются — так обещано в политике конфиденциальности. Эти копии лежат на том же диске, что и база, поэтому раз в неделю скачивайте свежую копию себе.</p></section>
  <section class="card"><header><h2>Пример данных</h2></header><p class="mute">Пять клиентов, заказы, витрина и расходы, чтобы посмотреть программу в работе. Пример помечен и удаляется одной кнопкой, ваши записи не трогает.</p><div class="row"><button class="btn" data-act="demoload">Загрузить пример</button><button class="btn danger" data-act="democlear">Удалить пример</button></div></section>
  <section class="card"><header><h2>Очистить после проверок</h2></header><p class="mute">Удалит клиентов, подписки, заказы, оплаты, доставки, витрину, отметки кухни, кабинеты и трекер клиентов — всё, что набрали для проверки. Останутся расходы, сотрудники, настройки и меню. Перед очисткой программа сама сохранит копию базы.</p><div class="row"><button class="btn danger" data-act="wipe">Очистить…</button></div></section>
  ${verLine()}`;
}
/** Строка версии: номер, ссылка «Что нового», сборка для разработчика. */
function verLine(extra = '') { return `<p class="ver${extra}">Ritmo, версия ${esc(S.data.version)} · <button class="linkbtn" data-act="changelog">Что нового</button><br><span class="small">сборка <span data-raw>${esc(S.data.build)}</span></span></p>`; }
let chlogCache = null;
/** «Что нового»: все версии из CHANGELOG.md, сверху — текущая. */
async function changelogSheet() {
  const head = `<div class="sh"><div><h2 id="sh-title">Что нового</h2><div class="sub">Сейчас — версия ${esc(S.data.version)}</div>${I18.lang !== 'ru' ? '<div class="small mute">Список изменений ведётся на русском.</div>' : ''}</div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>`;
  if (!chlogCache) { sheet(head + '<p class="mute">Загружаю…</p>'); try { chlogCache = await api('GET', '/api/changelog'); } catch (e) { sheet(head + '<p class="err">Не удалось загрузить список изменений.</p>'); return; } }
  const vs = chlogCache.versions || [];
  sheet(head + (vs.length ? `<div class="stack">${vs.map((v) => `<section class="card chlog"><header><h2>${esc(v.version)}${v.version === S.data.version ? ' <span class="pill ok">сейчас</span>' : ''}</h2><span class="mute small" data-raw>${esc(v.date)}</span></header><ul data-raw>${v.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></section>`).join('')}</div>` : '<p class="mute">Список изменений пуст.</p>'));
}
function staffForm(id) {
  const s = id ? staffCache.find((x) => x.id === id) : { role: 'cook', is_active: true };
  sheet(`<div class="sh"><h2 id="sh-title">${id ? 'Сотрудник' : 'Новый сотрудник'}</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <form class="form" data-form="staff" data-id="${id || ''}"><label class="f">Имя<input name="name" required value="${esc(s.name)}"></label><label class="f">Телефон для входа<input name="phone" type="tel" required inputmode="tel"${uzPhone(s.phone) ? ` data-phone value="${esc(s.phone ? phoneMask(s.phone).v : '')}"` : ` value="${esc(s.phone)}"`} placeholder="+998 90 123 45 67"></label>
  ${s.role === 'owner' ? '' : `<label class="f">Роль<select name="role"><option value="cook"${s.role === 'cook' ? ' selected' : ''}>Повар</option><option value="courier"${s.role === 'courier' ? ' selected' : ''}>Курьер</option></select></label>`}
  ${id ? (s.role === 'owner' ? '' : `<label class="chk"><input type="checkbox" name="is_active"${s.is_active ? ' checked' : ''}> Может входить</label>`) : '<label class="f">Временный пароль<input name="password" required minlength="8" autocomplete="new-password"><span class="hint">Не короче 8 символов. При первом входе сотрудник сменит его.</span></label>'}
  <div class="wide row"><span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`);
}

/* ================= точка на карте ================= */
function geoField(o, kind) {
  const g = hasGeo(o), kit = kind === 'kitchen';
  return `<div class="f wide geo" data-geo data-kind="${kind}"><span>${kit ? 'Точка кухни<span class="hint"> — отсюда курьер начинает вечерний маршрут</span>' : 'Точка на карте<span class="hint"> — курьер поедет прямо к воротам</span>'}</span>
    <div class="geo-box">
      <div class="geo-st" data-geo-st></div>
      <div class="geo-btns"><button type="button" class="btn sm" data-act="geomap">${ic('pin', 's')}Выбрать на карте</button><button type="button" class="btn sm" data-act="geohere">${ic('target', 's')}${kit ? 'Я на кухне' : 'Я у клиента'} — по GPS</button></div>
      <input type="text" data-geo-paste inputmode="url" autocomplete="off" placeholder="…или вставьте ссылку из Google/Яндекс Карт, Telegram или координаты" aria-label="Ссылка на точку или координаты">
      <div class="geo-sug" data-geo-sug hidden></div>
      <input type="hidden" name="lat" value="${g ? esc(o.lat) : ''}"><input type="hidden" name="lng" value="${g ? esc(o.lng) : ''}">
    </div></div>`;
}
function geoVal(box) { const la = box.querySelector('[name=lat]').value, ln = box.querySelector('[name=lng]').value; return la !== '' && ln !== '' ? { lat: +la, lng: +ln } : null; }
function geoPaint(box) {
  const p = geoVal(box), st = box.querySelector('[data-geo-st]'), note = box.dataset.note || '';
  st.innerHTML = p ? `<span class="geo-ok">${ic('pin', 's')}<b class="num">${llStr(p)}</b></span>${note ? `<span class="small ${box.dataset.warn ? 'warn-t' : 'mute'}">${esc(note)}</span>` : ''}<span class="geo-links"><a href="${esc(yPoint(p))}" target="_blank" rel="noopener">Открыть в Яндекс Картах</a><button type="button" class="linkbtn" data-act="geoclear">Убрать точку</button></span>`
    : `<span class="mute">${box.dataset.kind === 'kitchen' ? 'Точка не указана — маршрут начнётся с первого адреса списка' : 'Точка не указана — курьер будет искать по адресу и ориентиру'}</span>`;
  box.classList.toggle('set', !!p);
}
/** Поле точки могло перерисоваться, пока была открыта карта или ждали GPS (обновление с сервера, отложенная перерисовка
    после нажатия), — тогда берём то же поле, что сейчас на экране. Раньше выбранная точка в таком случае терялась. */
const geoLive = (box) => (!box ? null : document.contains(box) ? box : document.querySelector(`[data-geo][data-kind="${box.dataset.kind}"]`));
function geoSet(box, p, note, warn) {
  box = geoLive(box); if (!box) return;
  box.querySelector('[name=lat]').value = (+p.lat).toFixed(6); box.querySelector('[name=lng]').value = (+p.lng).toFixed(6);
  box.dataset.note = note || ''; if (warn) box.dataset.warn = '1'; else delete box.dataset.warn;
  S.dirty = true; // форма изменена: обновление с сервера не должно вернуть её к сохранённому виду
  geoPaint(box); geoSuggest(box, p);
  if (box.dataset.kind === 'kitchen') geoKitchen(p);
}
/** Точка кухни сохраняется сразу, без кнопки внизу настроек (1.64.1). */
async function geoKitchen(p) {
  try {
    const r = await api('POST', '/api/geo', { kind: 'kitchen', lat: p ? +p.lat : '', lng: p ? +p.lng : '' });
    if (S.data && S.data.cfg) S.data.cfg.kitchen = { lat: r.lat, lng: r.lng };
    toast(p ? 'Точка кухни сохранена — вечерний маршрут курьера начнётся от неё' : 'Точка кухни убрана');
  } catch (e) { toast(e.message); }
}
async function geoSuggest(box, p) {
  const sug = box.querySelector('[data-geo-sug]'); sug.hidden = true;
  let r; try { r = await api('GET', `/api/geo/reverse?lat=${+p.lat}&lng=${+p.lng}`); } catch (_) { return; }
  const cur = geoVal(box), f = box.closest('form');
  if (box.dataset.kind === 'kitchen' || !f || !f.elements.addr) return;
  if (!r || !r.ok || (!r.district && !r.addr) || !cur || !f || !document.contains(f) || Math.abs(cur.lat - p.lat) > 1e-5 || Math.abs(cur.lng - p.lng) > 1e-5) return;
  const dEl = box.dataset.kind === 'client' ? f.elements.district : null, aEl = f.elements.addr;
  const addrVal = dEl ? r.addr : [r.district, r.addr].filter(Boolean).join(', ');
  if ((!dEl || !dEl.value.trim()) && !aEl.value.trim()) {
    if (dEl && r.district) dEl.value = r.district;
    if (addrVal) aEl.value = addrVal;
    sug.innerHTML = `${ic('check', 's')}<span>Адрес подставлен по карте — проверьте и допишите дом или квартиру</span>`;
  } else {
    sug.innerHTML = `<span class="sp">По карте: <b>${esc([r.district, r.addr].filter(Boolean).join(', '))}</b></span><button type="button" class="btn sm" data-act="geofill" data-d="${esc(r.district)}" data-a="${esc(addrVal)}">Подставить в адрес</button>`;
  }
  sug.hidden = false;
}
async function geoParse(box, inp) {
  const text = inp.value.trim();
  if (!box || !text || box.dataset.busy || inp.dataset.tried === text) return;
  box.dataset.busy = '1'; inp.dataset.tried = text; inp.disabled = true;
  try {
    const r = await api('POST', '/api/geo/parse', { text });
    inp.value = ''; delete inp.dataset.tried;
    geoSet(box, r, r.far ? `Точка в ${nf(r.km)} км от Намангана — проверьте ссылку` : r.approx ? 'Взят центр карты из ссылки — уточните точку на карте' : 'Точка из ссылки', r.far || r.approx);
  } catch (e) { toast(e.message); } finally { delete box.dataset.busy; inp.disabled = false; }
}
// окно с картой и GPS — общие с кабинетом клиента: public/mappick.js
const gps = (o) => window.RtMap.gps(o);
/** Выбор точки: карта двигается под неподвижной булавкой в центре. Возвращает {lat,lng} или null. */
const openMap = (start, title) => window.RtMap.open(start, { title, toast });

/* ================= листы, подтверждения ================= */
let sheetCtx = {};
function sheet(html, ctx = {}) {
  ddClose();
  const w = $('#sheet'), b = $('#sh-body'), sc = $('.sheet', w).scrollTop;
  sheetCtx = ctx; b.innerHTML = html; if (window.RtMotion) RtMotion.show(w); else w.hidden = false; paint(b);
  if (ctx.quiet) { $('.sheet', w).scrollTop = sc; return; }
  $('.sheet', w).scrollTop = 0;
  const f = b.querySelector('input:not([type=hidden]):not([type=radio]):not([type=checkbox]),select,textarea'); if (f && !ctx.client) f.focus(); else $('.sheet', w).focus?.();
}
const lsGetSafe = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSetSafe = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* приватный режим */ } };
function closeSheet() { ddClose(); sheetCtx = {}; const w = $('#sheet'), b = $('#sh-body'); const clear = () => { if (b) b.innerHTML = ''; }; if (w && window.RtMotion) RtMotion.hide(w, clear); else { if (w) w.hidden = true; clear(); } }
// «Поделиться» и копирование телефон разрешает только по «настоящему» нажатию — эти кнопки идут обычным путём (public/tap.js)
if (window.RtTap) for (const k of ['paynote', 'msg', 'remind', 'askweek', 'copykitchen', 'copyroute', 'copybuy']) RtTap.slow.add(k);
/** Очистка после проверок (2.2.0): сколько чего удалится, что останется; подтверждение — число клиентов из списка. */
const WIPE_N = { clients: 'Клиенты', subs: 'Подписки и паузы', orders: 'Разовые заказы', pay: 'Оплаты, поступления и оформления в кабинете', dlv: 'Отметки доставки', marks: 'Отметки кухни', pool: 'Дни витрины Ocean', notes: 'Заметки и напоминания', fit: 'Трекер клиентов: вес, замеры, еда, тренировки', cab: 'Кабинеты клиентов: входы, уведомления, согласия', sms: 'Журнал SMS' };
async function wipeSheet() {
  let w; try { w = await api('GET', '/api/system/wipe'); } catch (err) { return handleErr(err); }
  const rows = Object.entries(WIPE_N).filter(([k]) => w.del[k]).map(([k, n]) => `<li><span class="sp">${esc(n)}</span><b class="num">${nf(w.del[k])}</b></li>`).join('');
  const n = w.del.clients || 0;
  sheet(`<div class="sh"><h2 id="sh-title">Очистить после проверок</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
    ${rows ? `<p>Удалится:</p><ul class="list wipe-l">${rows}</ul>` : '<p class="mute">Удалять нечего — проверочных записей нет.</p>'}
    <p>Останется:</p><ul class="list wipe-l"><li><span class="sp">Расходы</span><b class="num">${nf(w.keep.expenses)}</b></li><li><span class="sp">Сумма расходов</span><b>${money(w.keep.expSum)}</b></li><li><span class="sp">Сотрудники</span><b class="num">${nf(w.keep.staff)}</b></li><li><span class="sp">Настройки и меню</span><b>${ic('check', 's')}</b></li></ul>
    <p class="note">Перед очисткой сохраним копию базы — её можно скачать в разделе резервных копий. Вернуть данные можно только из этой копии.</p>
    ${rows ? `<form class="stack" data-form="wipe"><label class="f"><span>Чтобы подтвердить, введите число клиентов, которые удалятся: ${nf(n)}</span><input name="confirm" inputmode="numeric" autocomplete="off" required></label>
      <div class="row"><span class="sp"></span><button class="btn" type="button" data-act="close">Отмена</button><button class="btn danger" type="submit">Очистить</button></div></form>` : ''}`);
}
function ask(title, text, { input, okText = 'Да', danger } = {}) {
  return new Promise((resolve) => {
    sheet(`<div class="sh"><h2 id="sh-title">${esc(title)}</h2></div>${text ? `<p>${esc(text)}</p>` : ''}<form class="stack" data-form="ask">${input ? `<input name="v" required placeholder="${esc(input)}">` : ''}<div class="row"><span class="sp"></span><button class="btn" type="button" data-act="askno">Отмена</button><button class="btn ${danger ? 'danger' : 'pri'}" type="submit">${esc(okText)}</button></div></form>`, { ask: resolve });
    if (input) $('#sh-body input').focus();
  });
}
async function share(text) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Текст скопирован — вставьте его в Telegram'); if (window.RtMotion) RtMotion.done(RtMotion.last()); } catch (_) {
    sheet(`<div class="sh"><h2 id="sh-title">Скопируйте текст</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div><textarea id="cp" rows="12">${esc(text)}</textarea>`); $('#cp').select();
  }
}
async function act(method, url, body, msg) {
  try { const r = await api(method, url, body); if (msg) toast(msg); await reload(); return r || true; } catch (e) { handleErr(e); return null; }
}
function handleErr(e) {
  if (e.status === 401) { boot(); return; }
  if (e.code === 'password_change_required') { pwScreen(true); return; }
  toast(e.message || 'Ошибка');
}

/* ================= тексты для Telegram ================= */
function kitchenText(P) {
  const k = kitchenFor(P), L = [`Кухня, ${fd(P)}`];
  for (const b of k.blocks) {
    L.push('', `Питание на ${fd(b.D)} (день меню ${b.idx + 1}): ${(b.used.length ? b.used : ['bal']).map((p) => PL[p].n + ' ' + b.r[p].length).join(', ')}`);
    for (const m of b.meals) L.push(`• ${m.meal}${m.zam ? ' (замена вместо «' + m.zam + '»)' : ''}: ${m.dish} — ${m.eq.toFixed(1).replace('.', ',')} порц.`);
    for (const x of b.excl) L.push(`  ! ${x.name} (${x.plan}): ${exclTxt(x)}`);
  }
  return L.join('\n');
}
function routeText(P) {
  const d = courierFor(P), L = [`Доставка ${fd(P)}, 19:00–22:00`];
  d.items.forEach((x, i) => L.push(`${i + 1}. ${x.c.name}, ${x.c.phone || ''}\n   ${[x.c.district, x.c.addr].filter(Boolean).join(', ')}${x.c.mark ? ' (' + x.c.mark + ')' : ''}${hasGeo(x.c) ? '\n   ' + yPoint(x.c) : ''}\n   ${PL[x.s.plan].n} × ${x.ds.length} дн.${x.c.excl ? ' · без ' + x.c.excl : ''}${x.s.collect ? ' · взять ' + nf(x.s.collect) + ' сум' : ''}`));
  return L.join('\n');
}
function msgText(kind, sid) {
  const s = S.subs.get(sid), cl = S.clients.get(s.client_id) || {}, c = C(), st = subState(s, S.date), name = (cl.name || '').split(' ')[0];
  const per = (d) => nf(Math.round(subPrice(s.plan, d) / d / 100) * 100);
  if (kind === 'back') return `Здравствуйте, ${name}! Это ${c.brand}. Ваша программа «${DIR[dirOf(s)].n}» (рацион «${PL[s.plan].n}») закончилась ${fds(st.last)}. Продолжим? Можем снова привозить с ${fds(nextStart(S.data.today).D)}: 12 дней — ${nf(subPrice(s.plan, 12))} сум, 24 дня — ${nf(subPrice(s.plan, 24))} сум (${per(24)} сум за день).`;
  if (kind === 'trial') return `Здравствуйте, ${name}! Это ${c.brand}. Как вам пробные дни? Если понравилось, предлагаю подписку: чем дольше, тем выгоднее — 6 дней со скидкой ${kx(c.disc['6'])}%, 12 дней — ${kx(c.disc['12'])}%, 24 дня — ${kx(c.disc['24'])}%. «${PL[s.plan].n}» на 24 дня — ${nf(subPrice(s.plan, 24))} сум, это ${per(24)} сум за день. Начнём с ${fds(nextStart(S.data.today).D)}?`;
  return `Здравствуйте, ${name}! Это ${c.brand}. Ваша программа «${DIR[dirOf(s)].n}» (рацион «${PL[s.plan].n}») заканчивается ${fds(st.last)}. Продлим? 12 дней — ${nf(subPrice(s.plan, 12))} сум (скидка ${kx(c.disc['12'])}%), 24 дня — ${nf(subPrice(s.plan, 24))} сум (скидка ${kx(c.disc['24'])}%, ${per(24)} сум за день).`;
}

/* ================= выпадающие списки =================
   Системный список на macOS и Windows нельзя оформить, поэтому <select> остаётся в форме скрытым,
   а на экране — своя кнопка и меню в стиле программы. Поля с подсказками (datalist) — так же. */
const DD = { open: false, el: null, anchor: null, sel: null, combo: null, items: [], active: -1, up: false, buf: '', bufT: 0 };
function ddLabel(el) { const lab = el.closest('label'); return lab ? [...lab.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim() : ''; }
function ddSync(sel) {
  const b = sel.previousElementSibling; if (!b || !b.classList.contains('dd-btn')) return;
  const o = sel.options[sel.selectedIndex], t = o ? o.textContent : '', lt = ddLabel(sel);
  b.querySelector('.dd-val').textContent = t;
  b.setAttribute('aria-label', (lt ? lt + ': ' : '') + t);
}
function ddEnhance(root) {
  for (const sel of root.querySelectorAll('select:not(.dd-native)')) {
    sel.classList.add('dd-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'dd-btn'; b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = `<span class="dd-val"></span>${ic('chev', 's dd-chev')}`;
    sel.before(b); ddSync(sel);
    sel.addEventListener('focus', () => b.focus());
  }
  for (const inp of root.querySelectorAll('input[list]')) {
    const dl = document.getElementById(inp.getAttribute('list'));
    inp._combo = dl ? [...dl.options].map((o) => o.value).filter(Boolean) : [];
    inp.removeAttribute('list'); inp.autocomplete = 'off';
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false');
  }
}
function ddMenu() {
  if (DD.el) return DD.el;
  const m = document.createElement('div');
  m.className = 'dd-menu'; m.id = 'dd-menu'; m.setAttribute('role', 'listbox'); m.tabIndex = -1; m.hidden = true;
  m.addEventListener('mousedown', (e) => e.preventDefault()); // фокус остаётся на месте, пока выбирают мышью
  m.addEventListener('mousemove', (e) => { const o = e.target.closest('.dd-opt'); if (o && +o.dataset.i !== DD.active) ddActive(+o.dataset.i, false); });
  m.addEventListener('click', (e) => { const o = e.target.closest('.dd-opt'); if (o) ddPick(+o.dataset.i); });
  document.body.appendChild(m); DD.el = m; return m;
}
function ddShow(anchor, items, active) {
  const m = ddMenu();
  DD.open = true; DD.anchor = anchor; DD.items = items;
  m.innerHTML = items.map((it, i) => `<div class="dd-opt${it.selected ? ' sel' : ''}" role="option" id="dd-o-${i}" data-i="${i}" aria-selected="${it.selected ? 'true' : 'false'}"><span>${esc(it.label)}</span>${it.selected ? ic('check', 's') : ''}</div>`).join('');
  m.hidden = false; m.classList.remove('in');
  ddPlace(); ddActive(active, true);
  requestAnimationFrame(() => m.classList.add('in'));
}
function ddPlace() {
  if (!DD.open) return;
  const m = DD.el, r = DD.anchor.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth, gap = 6;
  if (r.bottom < 0 || r.top > vh || (!r.width && !r.height)) { ddClose(); return; }
  m.style.maxHeight = 'none';
  const below = vh - r.bottom - gap - 10, above = r.top - gap - 10, need = Math.min(m.scrollHeight, 320);
  DD.up = below < need && above > below;
  const w = Math.max(r.width, 200);
  m.style.width = w + 'px';
  m.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
  m.style.maxHeight = Math.max(120, Math.min(320, DD.up ? above : below)) + 'px';
  if (DD.up) { m.style.top = 'auto'; m.style.bottom = (vh - r.top + gap) + 'px'; } else { m.style.bottom = 'auto'; m.style.top = (r.bottom + gap) + 'px'; }
  m.style.transformOrigin = `${Math.round(Math.min(w, Math.max(0, r.left + r.width / 2 - parseFloat(m.style.left))))}px ${DD.up ? '100%' : '0'}`;
  m.classList.toggle('up', DD.up);
}
function ddActive(i, scroll) {
  DD.active = i;
  for (const o of DD.el.querySelectorAll('.dd-opt')) o.classList.toggle('act', +o.dataset.i === i);
  const id = i >= 0 ? 'dd-o-' + i : '';
  const host = DD.combo || DD.el;
  if (id) host.setAttribute('aria-activedescendant', id); else host.removeAttribute('aria-activedescendant');
  if (scroll && i >= 0) { const o = DD.el.querySelector(`[data-i="${i}"]`); if (o) o.scrollIntoView({ block: 'nearest' }); }
}
function ddClose(focusBack) {
  if (!DD.open) return;
  const { anchor, sel, combo } = DD;
  DD.open = false; DD.items = []; DD.active = -1; DD.sel = null; DD.combo = null;
  DD.el.hidden = true; DD.el.classList.remove('in'); DD.el.innerHTML = '';
  if (anchor) anchor.setAttribute('aria-expanded', 'false');
  if (combo) combo.removeAttribute('aria-activedescendant');
  if (focusBack && sel && anchor && document.contains(anchor)) anchor.focus();
}
function ddOpenSelect(btn) {
  const sel = btn.nextElementSibling; if (!sel || sel.tagName !== 'SELECT') return;
  ddClose();
  const items = [...sel.options].map((o) => ({ value: o.value, label: o.textContent, selected: o.selected }));
  DD.sel = sel; btn.setAttribute('aria-expanded', 'true');
  ddShow(btn, items, Math.max(0, sel.selectedIndex));
  DD.el.setAttribute('aria-label', ddLabel(sel) || 'Выбор');
  DD.el.focus({ preventScroll: true });
}
function ddOpenCombo(inp) {
  const q = inp.value.trim().toLowerCase();
  const list = (inp._combo || []).filter((v) => v.toLowerCase() !== q && (!q || v.toLowerCase().includes(q))).slice(0, 8);
  if (!list.length) { if (DD.combo === inp) ddClose(); return; }
  if (DD.open && DD.combo !== inp) ddClose();
  DD.combo = inp; inp.setAttribute('aria-expanded', 'true'); inp.setAttribute('aria-controls', 'dd-menu');
  ddMenu().setAttribute('aria-label', ddLabel(inp) || 'Подсказки');
  ddShow(inp, list.map((v) => ({ value: v, label: v })), -1);
}
function ddPick(i) {
  const it = DD.items[i]; if (!it) return;
  if (DD.sel) {
    const sel = DD.sel;
    sel.value = it.value; ddSync(sel);
    ddClose(true);
    sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (DD.combo) {
    const inp = DD.combo;
    inp.value = it.value; ddClose(); inp.focus();
    inp.dispatchEvent(new Event('input', { bubbles: true })); ddClose();
  }
}
function ddKey(e) {
  const n = DD.items.length, k = e.key;
  if (k === 'ArrowDown') { ddActive(Math.min(n - 1, DD.active + 1), true); return true; }
  if (k === 'ArrowUp') { ddActive(Math.max(0, DD.active - 1), true); return true; }
  if (k === 'Home') { ddActive(0, true); return true; }
  if (k === 'End') { ddActive(n - 1, true); return true; }
  if (k === 'PageDown') { ddActive(Math.min(n - 1, DD.active + 6), true); return true; }
  if (k === 'PageUp') { ddActive(Math.max(0, DD.active - 6), true); return true; }
  if (k === 'Escape') { ddClose(true); return true; }
  if (k === 'Enter' || (k === ' ' && DD.sel)) { if (DD.active >= 0) { ddPick(DD.active); return true; } return false; }
  if (k === 'Tab') { ddClose(); return false; }
  if (DD.sel && k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { // поиск по первым буквам
    clearTimeout(DD.bufT); DD.buf += k.toLowerCase(); DD.bufT = setTimeout(() => { DD.buf = ''; }, 700);
    const start = DD.buf.length === 1 ? DD.active + 1 : DD.active;
    for (let j = 0; j < n; j++) { const x = (start + j) % n; if (DD.items[x].label.toLowerCase().startsWith(DD.buf)) { ddActive(x, true); break; } }
    return true;
  }
  return false;
}
document.addEventListener('click', (e) => { const b = e.target.closest('.dd-btn'); if (!b) return; e.preventDefault(); if (DD.open && DD.anchor === b) ddClose(true); else ddOpenSelect(b); });
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if (DD.open && (t === DD.el || t === DD.combo)) { if (ddKey(e)) { e.preventDefault(); e.stopPropagation(); } return; }
  if (t.classList && t.classList.contains('dd-btn') && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); ddOpenSelect(t); return; }
  if (t._combo && e.key === 'ArrowDown') { e.preventDefault(); ddOpenCombo(t); if (DD.open) ddActive(0, true); }
}, true);
document.addEventListener('focusin', (e) => { const t = e.target; if (t._combo) ddOpenCombo(t); else if (DD.open && t !== DD.el && t !== DD.combo && t !== DD.anchor) ddClose(); });
document.addEventListener('input', (e) => { if (e.target._combo && document.activeElement === e.target) ddOpenCombo(e.target); });
document.addEventListener('focusout', (e) => { if (DD.open && e.target === DD.combo) setTimeout(() => { if (DD.combo && document.activeElement !== DD.combo) ddClose(); }, 120); });
document.addEventListener('pointerdown', (e) => { if (DD.open && !DD.el.contains(e.target) && !DD.anchor.contains(e.target)) ddClose(); }, true);
window.addEventListener('resize', ddPlace);
document.addEventListener('scroll', (e) => { if (DD.open && e.target !== DD.el) ddPlace(); }, true);

/* ================= события ================= */
const VIEWS = { today: vToday, clients: vClients, subs: vSubs, kitchen: vKitchen, delivery: vDelivery, money: vMoney, settings: vSettings };
function go() { const h = location.hash.slice(1); if (h === 'more') return; S.view = VIEWS[h] ? h : 'today'; closeSheet(); render(true); window.scrollTo(0, 0); }
function setDate(d) { if (!d) return; S.date = d; render(true); }
/** Наличные, которые курьер получил сегодня и ещё не сдал в кассу. */
function cashTile(T) {
  const cash = [...S.dlv.values()].filter((v) => v.kind === 'ev' && v.date === T && v.cash > 0 && !v.cash_accepted);
  return cash.length ? `<div class="tile s2" data-t="cashin"><div class="lbl">Курьер получил наличными</div><ul class="list">${cash.map((v) => { const s2 = S.subs.get(v.ref_id) || {}, cl = S.clients.get(s2.client_id) || {}; return `<li><span class="sp"><span class="t">${esc(cl.name || '—')}</span> ${money(v.cash)}</span><button class="btn sm pri" data-act="acceptcash" data-id="${v.ref_id}">Принять в кассу</button></li>`; }).join('')}</ul></div>` : '';
}
/** Колокольчик: всё, что считает цифра на нём, — продления, опрос, долги, наличные у курьера (те же блоки, что на главной). */
function alertsSheet() {
  const T = S.date;
  sheet(`<div class="sh"><div><h2 id="sh-title">Нужно внимание</h2><div class="sub">${esc(fd(T))}</div></div><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <div class="stg stgtiles">${eraseTile()}
  ${backupTile()}
  ${cashTile(T)}
  ${remTile('Продления', renewList(T), renewRow, 'renew', 'Ни у кого подписка не заканчивается в ближайшие 3 дня, недавно закончившихся без продления нет.', T)}
  ${debtTile(T)}
  ${remTile('Еженедельный опрос', weeklyList(T), weekRow, 'week', 'Все клиенты с подпиской отметились на этой неделе: вес и самочувствие записаны.', T)}</div>`);
}
/* Язык — кнопка в шапке (глобус и RU, UZ, EN) со своим меню, как в кабинете клиента. */
const LCODE = { ru: 'RU', uz: 'UZ', uzc: 'ЎЗ', en: 'EN' };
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
  m.className = 'dd-menu lmenu'; m.setAttribute('role', 'listbox'); m.setAttribute('aria-label', I18.tr('Язык программы'));
  m.innerHTML = `<div class="lm-h">${esc(I18.tr('Язык программы'))}</div>` + Object.entries(I18.LANGS).map(([k, n]) => {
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
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) langPick(opts[i].dataset.l); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); langClose(true); }
    else if (e.key === 'Tab') langClose();
  });
}
async function langPick(l) {
  if (!I18.LANGS[l]) return;
  if (l === I18.lang) return langClose(true);
  if (LM.el) LM.el.classList.add('busy');
  if (S.me) { try { await api('PUT', '/api/me/lang', { lang: l }); } catch (_) { /* запомним хотя бы на этом телефоне */ } }
  langClose(); I18.set(l);
}
document.addEventListener('pointerdown', (e) => { if (LM.el && !LM.el.contains(e.target) && !(LM.btn && LM.btn.contains(e.target))) langClose(); }, true);
window.addEventListener('resize', () => langClose());
/** «Ещё» = профиль, как в кабинете клиента: шапка с инициалами, разделы строками со стрелкой, пароль, выход (язык — в шапке). */
const MORE_SUB = { kitchen: 'Что готовить и наклейки на коробки', delivery: 'Маршрут курьера на вечер', settings: 'Цены, график, команда и резервные копии' };
function moreSheet() {
  const me = S.me, bk = BOTTOM[me.role] || [], items = navFor().filter(([k]) => !bk.includes(k));
  const ph = me.phone ? (uzPhone(me.phone) ? phoneMask(me.phone).v : String(me.phone)) : '';
  const row = (tag, attrs, icon, title, sub) => `<${tag} class="prow" ${attrs}><span class="pic">${ic(icon)}</span><span class="sp"><b>${title}</b>${sub ? `<span class="small mute">${sub}</span>` : ''}</span>${ic('right', 's')}</${tag}>`;
  sheet(`<div class="phead"><span class="pava" data-raw>${esc(initials(me.name))}</span><div class="sp"><h2 id="sh-title" data-raw>${esc(me.name)}</h2><div class="sub"><span>${esc(ROLE[me.role] || '')}</span>${ph ? ` · <span class="nw" data-raw>${esc(ph)}</span>` : ''}</div></div>
      <button class="iconbtn" type="button" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
    ${items.length ? `<div class="plist">${items.map(([k, n]) => row('a', `href="#${k}"`, k, n, MORE_SUB[k] || '')).join('')}</div>` : ''}
    <div class="plist">${themeRow()}${row('button', 'type="button" data-act="password"', 'key', 'Сменить пароль', '')}</div>
    <button class="pout" type="button" data-act="logout">${ic('logout', 's')} Выйти</button>
    ${verLine(' mt')}`);
}
/** Тема «Ритм» (2.0.0): как в телефоне, тёмная или светлая — выбор хранится на этом устройстве (theme.js). */
const THEMES = [['auto', 'Как в телефоне'], ['dark', 'Тёмная'], ['light', 'Светлая']];
function themeRow() {
  const cur = window.RtTheme ? RtTheme.mode : 'auto';
  return `<div class="prow top"><span class="pic">${ic('moon')}</span><span class="sp"><b>Тема</b><span class="seg thm" role="group" aria-label="Тема">${THEMES.map(([k, n]) => `<button type="button" class="btn sm${k === cur ? ' on' : ''}" data-act="theme" data-k="${k}" aria-pressed="${k === cur}">${n}</button>`).join('')}</span></span></div>`;
}
/** Смена темы: новая раскрывается кругом от нажатой кнопки (если браузер умеет и движение не выключено). */
function setTheme(k, btn) {
  if (!window.RtTheme) return;
  const done = () => { RtTheme.set(k); for (const b of document.querySelectorAll('[data-act="theme"]')) { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } };
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || !btn) return done();
  const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.documentElement.classList.add('wiping');
  const vt = document.startViewTransition(done);
  vt.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 450, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  vt.finished.finally(() => document.documentElement.classList.remove('wiping'));
}
// раздел, который уже открыт: адрес не меняется, поэтому окно закрываем сами
document.addEventListener('click', (e) => { const l = e.target.closest && e.target.closest('#sh-body a.prow[href^="#"]'); if (l && l.getAttribute('href') === location.hash) closeSheet(); });
function quickSheet() {
  sheet(`<div class="sh"><h2 id="sh-title">Добавить</h2><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>
  <div class="stack"><button class="btn block" data-act="client">${ic('clients', 's')}Клиента</button><button class="btn block" data-act="exp">${ic('money', 's')}Расход</button><button class="btn block" data-act="payin">${ic('plus', 's')}Поступление</button></div>`);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id, k = el.dataset.k;
  if (el.tagName === 'INPUT' && el.type !== 'checkbox') return;
  if (el.tagName === 'A' && !['openclient', 'more'].includes(a)) return;
  if (el.tagName === 'A') e.preventDefault();
  switch (a) {
    case 'dshift': setDate(addD(S.date, +el.dataset.n)); break;
    case 'dtoday': setDate(S.data.today); break;
    case 'close': closeSheet(); break;
    case 'lang': {
      const l = el.dataset.l; if (!I18.LANGS[l] || l === I18.lang) break;
      if (S.me) { try { await api('PUT', '/api/me/lang', { lang: l }); } catch (_) { /* запомним хотя бы на этом телефоне */ } } else { try { sessionStorage.setItem('rt_lang_pick', '1'); } catch (_) { /* приватный режим */ } }
      I18.set(l); break;
    }
    case 'askno': { const r = sheetCtx.ask; closeSheet(); if (r) r(null); break; }
    case 'more': moreSheet(); break;
    case 'alerts': alertsSheet(); break;
    case 'langmenu': langOpen(el); break;
    case 'quick': quickSheet(); break;
    case 'theme': setTheme(k, el); break;
    case 'tgo': { const t = $(`.content [data-t="${k}"]`); if (!t) { alertsSheet(); break; } t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash'); break; }
    case 'reloadpage': location.reload(); break;
    case 'logout': try { await api('POST', '/api/auth/logout'); } catch (_) { /* уже вышли */ } location.hash = ''; location.reload(); break;
    case 'password': pwScreen(false); break;
    case 'cf': S.ui.cf = k; render(true); break;
    case 'sf': S.ui.sf = k; render(true); break;
    case 'subpay': subPayForm(id); break;
    case 'baledit': balForm(id); break;
    case 'paynote': { const s = S.subs.get(id); if (!s) break; await share(payNoteText(id)); await act('POST', '/api/reminders', { client_id: s.client_id, kind: 'pay', ref_id: id }); break; }
    case 'subcsv': subsCsv(); break;
    case 'kdays': S.ui.kdays = +k; render(true); break;
    case 'fzadd': {
      const st = fzSt(k); st.parts.push(FZ_PART()); fzPut(k, st);
      const nd = fzRedraw(k, el), ins = nd ? nd.querySelectorAll('input[data-f=w]') : [];
      if (ins.length) ins[ins.length - 1].focus();
      break;
    }
    case 'fzdel': { const st = fzSt(k); st.parts = st.parts.filter((_, j) => j !== +el.dataset.i); if (!st.parts.length) st.parts = [FZ_PART()]; fzPut(k, st); fzRedraw(k, el); break; }
    case 'fzopen': { const d = el.closest('.fz-d'), open = d.classList.contains('shut'); S.ui.fzOpen = { ...(S.ui.fzOpen || {}), [k]: open }; d.classList.toggle('shut', !open); el.setAttribute('aria-expanded', open); break; }
    case 'fzbox': case 'fzall': {
      // отметка сразу на экране, потом на сервер; блюдо, где разложены все контейнеры, сворачивается с галочкой
      const keys = a === 'fzall' ? k.split(',') : [k], on = a === 'fzall' ? true : !S.marks.has(`${S.date}|pack|${k}`);
      for (const x of keys) { if (on) S.marks.add(`${S.date}|pack|${x}`); else S.marks.delete(`${S.date}|pack|${x}`); }
      const dk = (el.closest('.fz-d') && el.closest('.fz-d').querySelector('[data-act=fzopen]').dataset.k) || '', m = S.fzm && S.fzm.get(dk);
      if (m && fzPack(m).full) { S.fzJust = dk; if (S.ui.fzOpen) delete S.ui.fzOpen[dk]; }
      render(true); S.fzJust = null;
      await act('POST', '/api/kitchen/mark', { date: S.date, type: 'pack', keys, on });
      break;
    }
    case 'fzsel': {
      const st = fzSt(k), x = st.parts[+el.dataset.i], n = el.dataset.ing;
      if (!x) break;
      x.s = !n ? [] : x.s.includes(n) ? x.s.filter((y) => y !== n) : [...x.s, n];
      fzPut(k, st); fzRedraw(k, el); break;
    }
    case 'mshift': { let y = +S.ui.month.slice(0, 4), m = +S.ui.month.slice(5, 7) + +el.dataset.n; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } S.ui.month = y + '-' + pad(m); render(true); break; }
    case 'client': clientForm(id); break;
    case 'openclient': openClient(id); break;
    case 'sub': subForm(el.dataset.cid, id, null, el.dataset.plan); break;
    case 'kcpick': {
      // выбор рациона вручную в «Калориях и рационе»: подсветка и кнопка «Оформить» — на выбранный
      const box = el.closest('.kc'); if (!box) break;
      for (const b of box.querySelectorAll('.kc-plan')) { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
      const go = $('[data-kcgo]', box); if (go) { go.dataset.plan = k; $('span', go).textContent = `Оформить «${PL[k].n}»`; }
      break;
    }
    case 'body': bodyForm(id); break;
    case 'swaps': swapForm(id); break;
    case 'dlvpreset': { const f = el.closest('form'); S.dirty = true; dlvRefresh(f, k); toast('График заполнен — проверьте и сохраните'); break; }
    case 'setstart': { const f = el.closest('form'); if (f && f.start) { f.start.value = k; subHint(); } break; }
    case 'renew': { const s = S.subs.get(id); if (s) subForm(s.client_id, null, s); break; }
    case 'pause': pauseForm(id); break;
    case 'unpause': if (await act('POST', `/api/subs/${id}/pause`, { date: k, on: false }, 'Пауза снята')) pauseForm(id); break;
    case 'unstop': { const s = S.subs.get(id); if (await act('POST', `/api/subs/${id}/stop`, { date: null }, 'Остановка отменена') && s) openClient(s.client_id); break; }
    case 'exp': expForm(); break;
    case 'payin': payForm(); break;
    case 'paysub': {
      const s = S.subs.get(id); if (!s) break;
      if (s.paid) { if (!(await ask('Снять оплату?', `Оплата ${nf(s.price)} сум будет отменена в «Деньгах».`, { okText: 'Снять', danger: true }))) { openClient(s.client_id); break; } if (await act('POST', `/api/subs/${id}/pay`, { paid: false }, 'Оплата снята')) openClient(s.client_id); break; }
      subPayForm(id, true);
      break;
    }
    case 'delsub': { const s = S.subs.get(id); if (!s) break; if (await ask('Удалить подписку?', 'Её оплата тоже будет отменена.', { okText: 'Удалить', danger: true })) { if (await act('POST', `/api/subs/${id}/delete`, {}, 'Подписка удалена')) openClient(s.client_id); } else openClient(s.client_id); break; }
    case 'eraseclient': {
      const c = S.clients.get(id); if (!c) break;
      const live = clientSubs(id).some((x) => { const k = subState(x, S.date).k; return k === 'on' || k === 'soon'; });
      const warn = [live ? 'У клиента есть идущая или будущая подписка — она тоже будет удалена.' : '', c.credit ? `На балансе ${c.credit < 0 ? '−' : ''}${nf(Math.abs(c.credit))} сум — сначала верните или спишите.` : ''].filter(Boolean).join(' ');
      if (await ask('Удалить данные клиента навсегда?', `Сотрём имя, телефон, адрес, заметки, данные трекера, уведомления и вход в кабинет. Суммы оплат останутся без имени — для учёта. Вернуть данные будет нельзя.${warn ? ' ' + warn : ''}`, { okText: 'Удалить навсегда', danger: true })) {
        if (await act('POST', `/api/clients/${id}/erase`, { confirm: true }, 'Данные клиента удалены')) closeSheet();
      } else openClient(id);
      break;
    }
    case 'erasecancel': { if (await act('POST', `/api/clients/${id}/erase/cancel`, {}, 'Запрос на удаление снят')) openClient(id); break; }
    case 'delclient': { if (await ask('Удалить клиента?', 'Вместе с ним уйдут его подписки.', { okText: 'Удалить', danger: true })) { if (await act('POST', `/api/clients/${id}/delete`, {}, 'Клиент удалён')) closeSheet(); } else openClient(id); break; }
    case 'cancelpay': { const r = await ask('Отменить поступление?', 'Запись останется в истории с причиной отмены.', { input: 'Причина', okText: 'Отменить', danger: true }); if (r) await act('POST', `/api/payments/${id}/cancel`, { reason: r }, 'Поступление отменено'); break; }
    case 'cancelexp': { const r = await ask('Отменить расход?', 'Запись останется в истории с причиной отмены.', { input: 'Причина', okText: 'Отменить', danger: true }); if (r) await act('POST', `/api/expenses/${id}/cancel`, { reason: r }, 'Расход отменён'); break; }
    case 'msg': share(msgText(k, id)); break;
    case 'remind': { const s = S.subs.get(id); if (!s) break; await share(msgText(k, id)); await act('POST', '/api/reminders', { client_id: s.client_id, kind: k === 'trial' ? 'trial' : 'renew', ref_id: id }); break; }
    case 'askweek': await share(weekText(id)); await act('POST', '/api/reminders', { client_id: id, kind: 'week' }); if (sheetCtx.client === id) openClient(id, true); break;
    case 'checkin': checkinForm(id, sheetCtx.client === id); break;
    case 'changelog': S.updated = false; render(); changelogSheet(); break;
    case 'updok': S.updated = false; render(); break;
    case 'skiprenew': { const s = S.subs.get(id); if (s && await ask('Клиент не продлевает?', `${(S.clients.get(s.client_id) || {}).name || 'Клиент'} пропадёт из напоминаний о продлении, пока не оформите новую подписку.`, { okText: 'Не продлевает' }) && await act('POST', '/api/reminders', { client_id: s.client_id, kind: 'skip', ref_id: id }, 'Убрали из напоминаний')) openClient(s.client_id, true); break; }
    case 'unskip': if (await act('POST', '/api/reminders/clear', { client_id: id, kind: 'skip' }, 'Снова в напоминаниях') && sheetCtx.client === id) openClient(id, true); break;
    case 'cfgo': S.ui.cf = k; S.ui.q = ''; location.hash = '#clients'; break;
    case 'print': lblCleanup(); window.print(); break;
    case 'lblbox': printLabels('box'); break;
    case 'smstest': {
      el.disabled = true;
      try { const r = await api('POST', '/api/sms/test', {}); toast(r.status === 'test' ? 'Тестовый режим: SMS записано в журнал, но не отправлено' : r.skipped ? 'Уже отправлено' : 'SMS отправлено на ваш номер'); } catch (err) { handleErr(err); }
      smsCache = null; render(true); break;
    }
    case 'lbldish': printLabels('dish'); break;
    case 'tglink': {
      el.disabled = true;
      try { tgLinkSheet(await api('POST', '/api/tg/link', { lang: I18.lang })); } catch (err) { handleErr(err); }
      el.disabled = false; break;
    }
    case 'tgsend': {
      el.disabled = true;
      try { const r = await api('POST', '/api/tg/send', {}); toast(r.failed.length ? `Не ушло: ${r.failed.map((f) => f.title).join(', ')}` : 'Сводка отправлена'); } catch (err) { handleErr(err); }
      tgCache = null; render(true); break;
    }
    case 'tgdel': {
      const c = tgCache && tgCache.chats.find((x) => x.id === id);
      if (!c || !await ask('Отключить сводку?', `Чат «${c.title}» больше не будет получать итоги дня.`, { okText: 'Отключить', danger: true })) break;
      try { await api('POST', '/api/tg/remove', { id }); toast('Отключено'); } catch (err) { handleErr(err); }
      tgCache = null; render(true); break;
    }
    case 'copykitchen': share(kitchenText(S.date)); break;
    case 'copyroute': share(routeText(S.date)); break;
    case 'copybuy': share(`Закупка с ${fd(S.date)} на ${S.ui.kdays} раб. дн.:\n` + ingFor(S.date, S.ui.kdays).map((x) => `• ${x.name} — ${x.name === 'яйцо' ? Math.ceil(x.kg / 0.055) + ' шт' : x.kg.toFixed(1).replace('.', ',') + ' кг'}`).join('\n')); break;
    case 'kdone': case 'kbought': {
      const type = a === 'kdone' ? 'done' : 'bought', on = el.checked, key = `${S.date}|${type}|${k}`;
      if (on) S.marks.add(key); else S.marks.delete(key);
      await act('POST', '/api/kitchen/mark', { date: S.date, type, key: k, on });
      break;
    }
    case 'evst': {
      const cur = dget(S.date, 'ev', id).status, D0 = S.date, old = stopRects();
      const r = await act('POST', '/api/deliveries', { date: D0, kind: 'ev', ref_id: id, status: cur === k ? '' : k });
      if (r && S.view === 'delivery') { render(true); stopFlip(old); }
      // сервер посчитал, что было в сумке: показываем, сколько дней питания ушло клиенту; 8 секунд можно вернуть
      if (r && k === 'ok' && cur !== 'ok') {
        const d = courierFor(D0), all = d.items.length && d.items.every((x) => dget(D0, 'ev', x.s.id).status === 'ok');
        const who = ((S.subs.get(id) && S.clients.get(S.subs.get(id).client_id)) || {}).name || '';
        const undo = async () => { const o2 = stopRects(); if (await act('POST', '/api/deliveries', { date: D0, kind: 'ev', ref_id: id, status: '' })) { if (S.view === 'delivery') { render(true); stopFlip(o2); } toast('Отметка снята'); } };
        // последний адрес вечера — маленький праздник, один раз за вечер на этом телефоне
        const key = 'rt_dlv_done_' + D0;
        if (all && S.view === 'delivery' && !lsGetSafe(key)) { lsSetSafe(key, '1'); toastAct('Все адреса доставлены — спасибо!', 'Вернуть', undo); if (window.RtFx) RtFx.celebrate($('.kpi.main') || document.body, 36); }
        else toastAct(`${who ? who.split(' ')[0] + ': ' : ''}${r.days ? `доставлено ${dn(r.days)} питания` : 'доставлено'}`, 'Вернуть', undo);
      }
      break;
    }
    case 'evcash': { const cur = dget(S.date, 'ev', id); await act('POST', '/api/deliveries', { date: S.date, kind: 'ev', ref_id: id, cash: cur.cash ? 0 : +k }, cur.cash ? null : 'Отмечено: деньги у курьера'); break; }
    case 'acceptcash': await act('POST', '/api/deliveries/accept-cash', { date: S.date, ref_id: id }, 'Принято в кассу'); break;
    case 'geomap': { const box = el.closest('[data-geo]'); const r = await openMap(geoVal(box), box.dataset.kind === 'kitchen' ? 'Точка кухни' : 'Точка доставки клиента'); if (r) geoSet(box, r, 'Отмечено на карте'); break; }
    case 'geohere': {
      const box = el.closest('[data-geo]'); el.disabled = true; toast('Определяем местоположение…');
      try { const p = await gps(); geoSet(box, p, `По GPS, точность ±${nf(p.acc)} м${p.acc > 50 ? ' — лучше проверить на карте' : ''}`, p.acc > 50); } catch (er) { toast(er.message); }
      el.disabled = false; break;
    }
    case 'geoclear': { const box = el.closest('[data-geo]'); box.querySelector('[name=lat]').value = ''; box.querySelector('[name=lng]').value = ''; delete box.dataset.note; delete box.dataset.warn; box.querySelector('[data-geo-sug]').hidden = true; S.dirty = true; geoPaint(box); if (box.dataset.kind === 'kitchen') geoKitchen(null); break; }
    case 'geofill': { const f = el.closest('form'); if (f.elements.district && el.dataset.d) f.elements.district.value = el.dataset.d; if (el.dataset.a) f.elements.addr.value = el.dataset.a; el.closest('[data-geo-sug]').hidden = true; toast('Адрес подставлен — допишите дом или квартиру, если нужно'); break; }
    case 'geosave': {
      el.disabled = true; toast('Определяем местоположение…');
      let p; try { p = await gps(); } catch (er) { toast(er.message); el.disabled = false; break; }
      $('#toast')?.classList.remove('show');
      const weak = p.acc > 80 ? ` Точность низкая (±${nf(p.acc)} м) — лучше выйти на открытое место и нажать ещё раз.` : ` Точность ±${nf(p.acc)} м.`;
      if (await ask('Запомнить точку?', `${el.dataset.name}: сохраним место, где вы сейчас стоите.${weak} Нажимайте, только когда стоите у ворот или подъезда клиента.`, { okText: 'Запомнить' })) {
        await act('POST', '/api/geo', { kind: k, id, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }, 'Точка сохранена — теперь здесь будет кнопка «Маршрут»');
      }
      break;
    }
    case 'staffnew': staffForm(); break;
    case 'staffedit': staffForm(id); break;
    case 'staffpw': { const pw = await ask('Новый временный пароль', 'Сотрудник сменит его при входе. Все его сеансы будут закрыты.', { input: 'Не короче 8 символов', okText: 'Сохранить' }); if (pw) { try { await api('POST', `/api/staff/${id}/reset-password`, { password: pw }); toast('Пароль изменён'); staffCache = null; render(true); } catch (err) { handleErr(err); } } break; }
    case 'wipe': await wipeSheet(); break;
    case 'backup': try { const r = await api('POST', '/api/system/backup'); toast('Копия создана: ' + r.name); sysCache = null; render(true); } catch (err) { handleErr(err); } break;
    case 'demoload': await act('POST', '/api/demo/load', {}, 'Пример загружен'); break;
    case 'democlear': if (await ask('Удалить пример данных?', 'Удалятся только записи примера.', { okText: 'Удалить', danger: true })) await act('POST', '/api/demo/clear', {}, 'Пример удалён'); else closeSheet(); break;
    default: break;
  }
});
document.addEventListener('focusin', () => { S.tif = false; });
document.addEventListener('toggle', (e) => { const t = e.target; if (t.matches && t.matches('details.dlv-done')) S.ui.dlvDone = t.open; }, true);
document.addEventListener('paste', (e) => { const t = e.target; if (t.matches && t.matches('[data-geo-paste]')) setTimeout(() => geoParse(t.closest('[data-geo]'), t), 0); });
document.addEventListener('keydown', (e) => { const t = e.target; if (e.key === 'Enter' && t.matches && t.matches('[data-geo-paste]')) { e.preventDefault(); geoParse(t.closest('[data-geo]'), t); } });
document.addEventListener('focusout', (e) => { if (!S.painting && $('.content') && $('.content').contains(e.target)) setTimeout(() => render(), 0); });
/** Поля сумм и чисел с тысячами: пробелы между разрядами ставятся сами, курсор остаётся после той же цифры. */
const GROUPED = /^(amount|price|total|courierRate|p_.+|ing_.+|k_.+|fz_[wta])$/;
function groupDigits(el) {
  const v = el.value, pos = el.selectionStart == null ? v.length : el.selectionStart;
  const before = v.slice(0, pos).replace(/\D/g, '').length;
  const d = v.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
  const out = d ? nf(+d) : '';
  if (out === v) return;
  el.value = out;
  let i = 0, seen = 0;
  while (i < out.length && seen < before) { if (/\d/.test(out[i])) seen++; i++; }
  try { el.setSelectionRange(i, i); } catch (_) { /* поле без курсора */ }
}
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.tagName === 'INPUT' && t.getAttribute('inputmode') === 'numeric' && GROUPED.test(t.name)) groupDigits(t);
  if (t.dataset && t.dataset.fz) { fzInput(t); return; }
  if (t.dataset && t.dataset.fza) { fzAInput(t); return; }
  if (t.id === 'csearch') { S.ui.q = t.value; render(true); return; }
  if (t.id === 'ssearch') { S.ui.sq = t.value; render(true); return; }
  if (t.closest('[data-form=cfg]')) { S.dirty = true; if (/^(w|dv)_\d$/.test(t.name)) dlvRefresh(t.closest('form')); }
  if (t.dataset && t.dataset.smsprev) {
    const h = $('#smsprev-' + t.dataset.smsprev), l = t.dataset.smslang;
    if (h && l) { const x = smsCheckL(t.value || t.placeholder, l); h.textContent = x.text; h.classList.toggle('err', !x.ok); }
    else if (h) { h.textContent = smsPreview(t.value); h.classList.toggle('err', !smsCheck(t.value).ok); }
  }
  if (t.dataset && t.dataset.act) S.tif = true;
  const f = t.closest('[data-form=sub]');
  if (f && t.name === 'goal') { for (const r of f.querySelectorAll('input[name=goal]')) r.closest('label').classList.toggle('on', r.checked); dirRefresh(f, true); }
  if (f && t.name === 'plan') setTimeout(() => dirRefresh(f, false), 0);
  if (f && ['plan', 'days', 'days_other', 'goal'].includes(t.name)) {
    const d = subDays(f); $('[data-other]', f).hidden = !d.other;
    if (d.days > 0) f.price.value = nf(subPrice(f.plan.value, d.days, d.trial));
    priceHint(f);
  }
  if (f && t.name === 'price') priceHint(f);
  if (f && t.name === 'pay') payMode(f);
  if (f && ['days', 'days_other', 'start', 'sun'].includes(t.name)) subHint();
  if (t.closest('[data-form=body]')) bodyLive();
  if (t.type === 'radio' && t.closest('form')) { for (const r of t.closest('form').querySelectorAll(`input[name="${t.name}"]`)) r.closest('label').classList.toggle('on', r.checked); }
  if (t.name === 'method' && t.form && t.form.dataset.form === 'subpay') { const b = t.value === 'баланс'; for (const x of t.form.querySelectorAll('[data-isbal]')) x.hidden = !b; for (const x of t.form.querySelectorAll('[data-nobal]')) x.hidden = b; }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'wdate' && t.value) { setDate(t.value); return; }
  if (t.matches('[data-geo-paste]')) { geoParse(t.closest('[data-geo]'), t); return; }
  if (t.dataset.chg === 'tgat') { try { await api('POST', '/api/tg/at', { at: t.value }); toast('Время сохранено'); } catch (err) { handleErr(err); } tgCache = null; render(true); return; }
  if (t.name === 'start' && t.closest('[data-form=sub]')) subHint();
  if (t.dataset.act === 'evnote') { S.tif = false; await act('POST', '/api/deliveries', { date: S.date, kind: 'ev', ref_id: t.dataset.id, note: t.value }, 'Комментарий сохранён'); }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const kind = f.dataset.form, id = f.dataset.id, fdat = Object.fromEntries(new FormData(f));
  const btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
  try {
    if (kind === 'ask') { const r = sheetCtx.ask; closeSheet(); if (r) r(fdat.v ?? true); return; }
    if (kind === 'client') {
      const r = await act(id ? 'PUT' : 'POST', id ? `/api/clients/${id}` : '/api/clients', { first_name: fdat.first_name, last_name: fdat.last_name, phone: fdat.phone, district: fdat.district, addr: fdat.addr, mark: fdat.mark, lat: llv(fdat.lat), lng: llv(fdat.lng), src: fdat.src, promo: fdat.promo, excl: fdat.excl, note: fdat.note, sms_off: 'sms_off' in fdat, lang: fdat.lang || 'ru' }, 'Клиент сохранён');
      if (r) openClient(id || r.id);
    }
    if (kind === 'sub') {
      const d = subDays(f), cid = f.dataset.cid, old = id ? S.subs.get(id) : null;
      const body = { client_id: cid, plan: fdat.plan, goal: fdat.goal || '', days: d.days, start: fdat.start, price: num(fdat.price), note: fdat.note || '', trial: d.trial || (d.other && !!(old && old.trial)) };
      if (fdat.sun !== undefined) body.sun = fdat.sun === '1'; // у начавшейся подписки поле заблокировано — не шлём
      if (!id) {
        if (fdat.pay === 'now' && body.price > 0 && !fdat.method) { toast('Выберите способ оплаты'); return; }
        body.pay = fdat.pay; if (fdat.pay === 'now') body.method = fdat.method;
      }
      const r = await act(id ? 'PUT' : 'POST', id ? `/api/subs/${id}` : '/api/subs', body, 'Подписка сохранена');
      if (r) openClient(cid);
    }
    if (kind === 'subpay') {
      if (!fdat.method) { toast('Выберите способ оплаты'); return; }
    }
    if (kind === 'bal') {
      const n = num(fdat.amount);
      if (!(n > 0)) { toast('Укажите сумму'); return; }
      const r = await act('POST', `/api/clients/${id}/balance`, { amount: n * (fdat.dir === '-1' ? -1 : 1), note: fdat.note || '' }, fdat.dir === '-1' ? 'Списано с баланса' : 'Баланс пополнен');
      if (r) openClient(id);
    }
    if (kind === 'subpay' && fdat.method === 'баланс') {
      const s = S.subs.get(id), r = s && await act('POST', `/api/subs/${id}/pay-balance`, {}, null);
      if (r) { toast(r.left ? `С баланса — ${nf(r.take)} сум. Осталось оплатить ${nf(r.left)} сум` : `Оплачено с баланса: ${nf(r.take)} сум`); if (r.left) subPayForm(id, f.dataset.back); else if (f.dataset.back) openClient(s.client_id); else closeSheet(); }
    } else if (kind === 'subpay') {
      const s = S.subs.get(id), cl = s && S.clients.get(s.client_id) || {};
      if (s && await act('POST', `/api/subs/${id}/pay`, { paid: true, method: fdat.method }, 'Оплата записана')) {
        if (f.dataset.back) openClient(s.client_id); else closeSheet();
        if (cl.promo && !clientSubs(s.client_id).some((o) => o.id !== id && o.paid && !o.trial)) toast(`Тренеру ${cl.promo}: 10% = ${nf(s.price * 0.1)} сум — добавьте в расходы`);
      }
    }
    if (kind === 'checkin') {
      const r = await act('POST', `/api/clients/${id}/checkin`, { weight_kg: String(fdat.weight_kg || '').trim(), text: fdat.text || '' }, 'Опрос записан');
      if (r) { if (f.dataset.back) openClient(id); else closeSheet(); hintToast(r); }
    }
    if (kind === 'swaps') {
      const r = await act('PUT', `/api/clients/${id}/swaps`, { swaps: new FormData(f).getAll('sw') }, 'Замены сохранены');
      if (r) openClient(id);
    }
    if (kind === 'pause') {
      const mode = e.submitter && e.submitter.value, s = S.subs.get(id);
      const r = mode === 'stop' ? await act('POST', `/api/subs/${id}/stop`, { date: fdat.date }, 'Подписка остановлена с ' + fds(fdat.date)) : await act('POST', `/api/subs/${id}/pause`, { date: fdat.date, on: true }, 'Пауза добавлена, подписка продлена на день');
      if (r && s) openClient(s.client_id);
    }
    if (kind === 'body') {
      const b = bodyFromForm(f);
      if (!b.life) { toast('Работа и быт — выберите, как проходит обычный день клиента'); return; }
      const r = await act('PUT', `/api/clients/${id}/body`, { sex: b.sex, age: num(fdat.age), height_cm: num(fdat.height_cm), weight_kg: String(fdat.weight_kg || '').trim(), life: b.life, sports: b.sports, goal: b.goal }, 'Данные сохранены');
      if (r) { openClient(id); hintToast(r); }
    }
    if (kind === 'note') { const r = await act('POST', `/api/clients/${id}/notes`, { text: fdat.text }, 'Записано'); if (r) openClient(id); }
    if (kind === 'wipe') {
      const b = $('button[type=submit]', f); b.disabled = true;
      try { const r = await api('POST', '/api/system/wipe', { confirm: num(fdat.confirm) }); closeSheet(); sysCache = null; await reload(true); toast(r.backup ? 'Готово. Копия базы до очистки сохранена.' : 'Готово'); } catch (err) { b.disabled = false; handleErr(err); }
      return;
    }
    if (kind === 'exp') { if (await act('POST', '/api/expenses', { request_id: f.dataset.rid, date: fdat.date, cat: fdat.cat, amount: num(fdat.amount), note: fdat.note }, 'Расход записан')) closeSheet(); }
    if (kind === 'pay') { if (await act('POST', '/api/payments', { request_id: f.dataset.rid, date: fdat.date, who: fdat.who, amount: num(fdat.amount), method: fdat.method }, 'Поступление записано')) closeSheet(); }
    if (kind === 'fitoffer') {
      const n = fitCache ? (fdat.to === 'all' ? fitCache.total : fitCache.nosub) : 0;
      if (!(await ask('Отправить предложение?', `«${fdat.title}» получат ${n} ${plural(n, 'человек', 'человека', 'человек')} — в «Новости» кабинета и push.`, { okText: 'Отправить' }))) return;
      try { const r = await api('POST', '/api/fit/offer', { title: fdat.title, body: fdat.body, to: fdat.to }); toast(`Отправлено: ${r.n}, push — ${r.push}`); f.reset(); fitCache = null; render(true); } catch (err) { handleErr(err); }
    }
    if (kind === 'staff') {
      const body = { name: fdat.name, phone: fdat.phone, role: fdat.role || 'owner' };
      try {
        if (id) { body.is_active = 'is_active' in fdat || (staffCache.find((x) => x.id === id) || {}).role === 'owner'; await api('PUT', `/api/staff/${id}`, body); } else { body.password = fdat.password; await api('POST', '/api/staff', body); }
        toast('Сохранено'); staffCache = null; closeSheet(); render(true);
      } catch (err) { handleErr(err); }
    }
    if (kind === 'cfg') {
      const c = C(), prices = {}, disc = {}, ingPrices = {};
      for (const k2 of Object.keys(c.prices)) prices[k2] = num(fdat['p_' + k2]) || c.prices[k2];
      for (const d of ['6', '12', '24']) disc[d] = +String(fdat['d_' + d]).replace(',', '.') || 0;
      delete prices.trial;
      for (const n of Object.keys(S.data.menu.prices)) { const v = num(fdat['ing_' + n]); if (v && v !== S.data.menu.prices[n]) ingPrices[n] = v; else if (c.ingPrices[n]) ingPrices[n] = c.ingPrices[n]; }
      const body = { brand: fdat.brand, variant: fdat.variant, menuStart: fdat.menuStart, prices, disc, courierRate: num(fdat.courierRate), kitchen: { lat: fdat.lat ?? '', lng: fdat.lng ?? '' }, poolPct: c.poolPct, taxLow: +String(fdat.taxLow).replace(',', '.'), taxHigh: +String(fdat.taxHigh).replace(',', '.'),
        workdays: W7.filter((w) => fdat['w_' + w]), delivery: dlvBody(fdat), ingPrices, kcal: Object.fromEntries(PK.map((k) => [k, num(fdat['k_' + k]) || c.kcal[k]])),
        trialPct: +String(fdat.trialPct ?? c.trialPct).replace(',', '.') || 0,
        label: { w: num(fdat.lw) || c.label.w, h: num(fdat.lh) || c.label.h, shelf: num(fdat.lshelf) || c.label.shelf, store: fdat.lstore || c.label.store, qr: 'lqr' in fdat, roll: fdat.lroll || c.label.roll || 'plain' },
        sms: { on: 'sms_on' in fdat, phone: fdat.sms_phone || '', delivery: { on: 'sms_d_on' in fdat, hour: +fdat.sms_d_h, text: fdat.sms_d_t, tx: { uz: fdat.sms_d_uz || '', en: fdat.sms_d_en || '' } },
          renew: { on: 'sms_r_on' in fdat, hour: +fdat.sms_r_h, days: +fdat.sms_r_d, text: fdat.sms_r_t, tx: { uz: fdat.sms_r_uz || '', en: fdat.sms_r_en || '' } }, welcome: { on: 'sms_w_on' in fdat, text: fdat.sms_w_t, tx: { uz: fdat.sms_w_uz || '', en: fdat.sms_w_en || '' } } },
        cabinet: { on: 'cab_on' in fdat, signup: 'cab_signup' in fdat, cash: 'cab_cash' in fdat, cutoff: +fdat.cab_cutoff || 15 },
        social: { instagram: fdat.soc_ig || '', telegram: fdat.soc_tg || '' },
        legal: { name: fdat.lg_name || '', inn: fdat.lg_inn || '', email: fdat.lg_email || '', addr: fdat.lg_addr || '' } };
      S.dirty = false;
      await act('PUT', '/api/settings', body, 'Настройки сохранены');
      cabCache = null;
      render(true);
    }
  } finally { if (btn && document.contains(btn)) btn.disabled = false; }
});
window.addEventListener('hashchange', go);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (window.RtMotion ? RtMotion.isOpen($('#sheet')) : !$('#sheet')?.hidden)) { const r = sheetCtx.ask; closeSheet(); if (r) r(null); } });
document.addEventListener('click', (e) => { if (e.target.id === 'sheet') { const r = sheetCtx.ask; closeSheet(); if (r) r(null); } });

/* ================= вход ================= */
/* Маска телефона (как в кабинете клиента): «+998 » подставляется само, пробелы — по ходу ввода: +998 90 123 45 67.
   Номер, вставленный целиком в любом виде (998…, 90…, +998…), приводится к тому же виду. Поля с атрибутом data-phone. */
function phoneMask(raw) {
  const s = String(raw || ''), all = s.replace(/\D/g, '');
  const cc = all.startsWith('998') && (all.length > 9 || /^\s*\+\s*9/.test(s)); // «+998 9…» при наборе или «998…» целиком
  const d = (cc ? all.slice(3) : all).slice(0, 9);
  return { v: '+998 ' + [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' '), cc, n: d.length };
}
/** Переформатировать поле и вернуть курсор после той же цифры, на которой он был. */
function phoneInput(t) {
  const at = t.selectionStart ?? t.value.length, m = phoneMask(t.value);
  const wasEnd = at >= t.value.length;
  let k = Math.max(0, t.value.slice(0, at).replace(/\D/g, '').length - (m.cc ? 3 : 0)); // цифр номера до курсора
  t.value = m.v;
  let pos = 5;
  if (wasEnd) pos = m.v.length;
  else for (; pos < m.v.length && k > 0; pos++) if (/\d/.test(m.v[pos])) k--;
  try { t.setSelectionRange(pos, pos); } catch (_) { /* поле без курсора */ }
}
/** Узбекский номер (или пусто) — маску ставим; иностранный номер сотрудника оставляем как есть. */
const uzPhone = (p) => !p || /^(998)?\d{9}$/.test(String(p).replace(/\D/g, ''));
document.addEventListener('focusin', (e) => { const t = e.target; if (t.matches && t.matches('input[data-phone]') && !phoneMask(t.value).n) { t.value = '+998 '; try { t.setSelectionRange(5, 5); } catch (_) { /* нет курсора */ } } });
document.addEventListener('focusout', (e) => { const t = e.target; if (t.matches && t.matches('input[data-phone]') && !phoneMask(t.value).n) t.value = ''; });
document.addEventListener('input', (e) => { const t = e.target; if (t.matches && t.matches('input[data-phone]')) phoneInput(t); });
function authBox(inner) {
  $('#app').innerHTML = `<div class="auth"><div class="box"><div class="brand"><span class="mark" aria-hidden="true"><svg viewBox="0 0 100 100"><rect width="100" height="100" rx="23" fill="#0c1410"/><polygon points="50.00,15.00 60.25,25.25 74.75,25.25 74.75,39.75 85.00,50.00 74.75,60.25 74.75,74.75 60.25,74.75 50.00,85.00 39.75,74.75 25.25,74.75 25.25,60.25 15.00,50.00 25.25,39.75 25.25,25.25 39.75,25.25" fill="none" stroke="#eef3e8" stroke-width="6.00" stroke-linejoin="round"/><polygon points="56.51,34.29 59.20,40.80 65.71,43.49 63.01,50.00 65.71,56.51 59.20,59.20 56.51,65.71 50.00,63.01 43.49,65.71 40.80,59.20 34.29,56.51 36.99,50.00 34.29,43.49 40.80,40.80 43.49,34.29 50.00,36.99" fill="#c6f432"/></svg></span><span class="wm">ritmo<b>.</b></span></div>${inner}${langBar()}<p class="ver">${esc(document.querySelector('meta[name=pp-version]')?.content || '')}</p></div></div><div class="toast" id="toast" role="status" aria-live="polite"></div>`;
}
function loginScreen() {
  authBox(`<h2>Вход</h2><form class="stack" id="login"><label class="f">Телефон<input name="phone" type="tel" inputmode="tel" autocomplete="username" data-phone required placeholder="+998 90 123 45 67"></label><label class="f">Пароль<input name="password" type="password" autocomplete="current-password" required></label><p class="err" id="lerr" hidden></p><button class="btn pri block" type="submit">Войти</button></form>`);
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true;
    try { const r = await api('POST', '/api/auth/login', { phone: f.phone.value, password: f.password.value }); if (r.must_change_password) pwScreen(true); else boot(); } catch (err) { $('#lerr').hidden = false; $('#lerr').textContent = err.message; if (window.RtMotion) RtMotion.shake(f); b.disabled = false; }
  });
}
function setupScreen() {
  authBox(`<h2>Первичная настройка</h2><p class="mute small">Код настройки — в переменной PP_SETUP_TOKEN на Railway или в журнале запуска сервиса.</p><form class="stack" id="setup"><label class="f">Код настройки<input name="setup_code" required autocomplete="off"></label><label class="f">Ваше имя<input name="name" required></label><label class="f">Телефон для входа<input name="phone" type="tel" inputmode="tel" autocomplete="tel" data-phone required placeholder="+998 90 123 45 67"></label><label class="f">Пароль<input name="password" type="password" minlength="8" autocomplete="new-password" required><span class="hint">Не короче 8 символов</span></label><p class="err" id="serr" hidden></p><button class="btn pri block" type="submit">Создать владельца</button></form>`);
  $('#setup').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true;
    try { await api('POST', '/api/setup', Object.fromEntries(new FormData(f))); boot(); } catch (err) { $('#serr').hidden = false; $('#serr').textContent = err.message; if (window.RtMotion) RtMotion.shake(f); b.disabled = false; }
  });
}
function pwScreen(forced) {
  const html = `<h2>${forced ? 'Придумайте свой пароль' : 'Смена пароля'}</h2>${forced ? '<p class="mute small">Вы вошли с временным паролем. Смените его, чтобы продолжить.</p>' : ''}<form class="stack" id="pw"><label class="f">Текущий пароль<input name="current_password" type="password" autocomplete="current-password" required></label><label class="f">Новый пароль<input name="new_password" type="password" minlength="8" autocomplete="new-password" required><span class="hint">Не короче 8 символов</span></label><p class="err" id="perr" hidden></p><div class="row">${forced ? '' : '<button class="btn" type="button" data-act="close">Отмена</button>'}<span class="sp"></span><button class="btn pri" type="submit">Сохранить</button></div></form>`;
  if (forced) authBox(html); else sheet(`<div class="sh"><span></span><button class="iconbtn" data-act="close" aria-label="Закрыть">${ic('x')}</button></div>${html}`);
  $('#pw').addEventListener('submit', async (e) => {
    e.preventDefault(); e.stopPropagation(); const f = e.target, b = f.querySelector('[type=submit]'); b.disabled = true;
    try { await api('POST', '/api/auth/change-password', Object.fromEntries(new FormData(f))); toast('Пароль изменён'); if (forced) boot(); else closeSheet(); } catch (err) { $('#perr').hidden = false; $('#perr').textContent = err.message; if (window.RtMotion) RtMotion.shake(f); b.disabled = false; }
  });
}

/* ================= запуск и обновление ================= */
let poll = 0;
async function check() {
  try {
    const r = await api('GET', '/api/rev');
    if (S.offline) { S.offline = false; render(); }
    if (r.build && S.build && assetsOf(r.build) !== assetsOf(S.build) && !S.newVersion) { S.newVersion = true; S.nextVersion = r.version; render(); }
    if (r.rev !== S.rev) await reload();
  } catch (e) {
    if (e.status === 401) { clearInterval(poll); boot(); return; }
    if (e.code === 'offline' && !S.offline) { S.offline = true; render(); }
  }
}
async function boot() {
  clearInterval(poll);
  try {
    const me = await api('GET', '/api/me');
    S.me = me.staff;
    // язык: выбранный на экране входа — запоминаем у сотрудника; иначе — тот, что сохранён у него (с другого телефона)
    let picked = false; try { picked = sessionStorage.getItem('rt_lang_pick') === '1'; sessionStorage.removeItem('rt_lang_pick'); } catch (_) { /* приватный режим */ }
    const mine = S.me.lang || 'ru';
    if (picked) { if (mine !== I18.lang) api('PUT', '/api/me/lang', { lang: I18.lang }).catch(() => {}); } else if (S.me.lang && mine !== I18.lang && I18.LANGS[mine]) { I18.set(mine); return; }
    if (S.me.must_change_password) return pwScreen(true);
    S.data = null; $('#app').innerHTML = '';
    await reload();
    go();
    poll = setInterval(check, 15000);
  } catch (e) {
    if (e.status === 401) {
      try { const st = await api('GET', '/api/setup/status'); return st.needed ? setupScreen() : loginScreen(); } catch (_) { /* нет связи */ }
    }
    authBox(`<h2>Нет связи</h2><p class="mute">${esc(e.message)}</p><button class="btn pri" data-act="reloadpage">Повторить</button>`);
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me && S.data) check(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
I18.ready().then(boot, boot);
})();

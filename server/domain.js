'use strict';
// Бизнес-правила Ritmo: клиенты, подписки, заказы, деньги, кухня, доставка, Ocean, настройки, команда.
const db = require('./db');
const time = require('./time');
const { err, uuid, V } = require('./util');
const auth = require('./auth');
const geo = require('./geo');
const MENU = require('./menu.json');
const sms = require('./sms');
const notices = require('./notices');
const i18n = require('./i18n');

const PLANS = ['mini', 'lite', 'bal', 'bal2', 'sport', 'max', 'mass', 'ou', 'brk'];
// Duo и Morning сняты с продажи (1.57.0): нигде не продаются и не настраиваются. Ключи остаются для оформленных раньше подписок и истории.
const RETIRED = ['ou', 'brk'];
const SALE = PLANS.filter((k) => !RETIRED.includes(k));
const OLD_DISC = { 6: 3, 12: 5, 24: 8 };
/** Направления подписки (программы по цели) и рацион по умолчанию, если в форме его не выбрали. */
const SUB_GOALS = ['lose', 'keep', 'gain', 'sport'];
const GOAL_PLAN = { mini: 'lose', lite: 'lose', bal: 'keep', bal2: 'keep', sport: 'sport', max: 'gain', mass: 'gain', ou: 'keep', brk: 'keep' };
const METHODS = ['наличные', 'Click', 'Payme', 'Uzum', 'QR', 'перевод'];
const ECAT = ['Продукты', 'Упаковка', 'Аренда', 'Зарплата', 'Курьер (сдельно)', 'Коммуналка', 'Реклама', 'Тренерам (10%)', 'Оборудование', 'Прочее'];
/** Рулон наклеек: plain — белый; band — из типографии с зелёной полосой сверху; window — зелёный с белым окном под печать. */
const ROLLS = ['plain', 'band', 'window'];
const DEF_CFG = {
  brand: 'Ritmo',
  prices: { mini: 69000, lite: 79000, bal: 99000, bal2: 109000, sport: 129000, max: 139000, mass: 159000, ou: 55000, brk: 35000, lunch: 35000, snack: 15000, kids: 15000, iftar: 35000 },
  disc: { 6: 3, 12: 7, 24: 12 },
  trialPct: 22, // пробные 2 дня: скидка от цены рациона, один раз на клиента
  // Ritmo Start, Lite, Balance, Standard, Pro, Max, Ultra, Duo (обед + ужин), Morning (завтрак + перекус).
  // Balance — ровно по техкартам (~1530); множители порций остальных кухня считает из этих калорий
  kcal: { mini: 1000, lite: 1250, bal: 1500, bal2: 1750, sport: 2000, max: 2250, mass: 2500, ou: 820, brk: 550 },
  menuStart: '2027-01-18',
  workdays: [1, 2, 3, 4, 5, 6],
  // каждый вечер — на завтра; воскресным вечером не возим: в субботу — и на понедельник (с 1.58.0, раньше — через день на 2 дня)
  delivery: [{ eve: 1, days: [2] }, { eve: 2, days: [3] }, { eve: 3, days: [4] }, { eve: 4, days: [5] }, { eve: 5, days: [6] }, { eve: 6, days: [1] }],
  courierRate: 8000, poolPct: 10, variant: 'A', taxLow: 1, taxHigh: 4, taxThr: 1000000000, vatThr: 4944000000,
  ingPrices: {},
  // наклейки для термопринтера: размер, мм; срок годности, часов от дня готовки; условия хранения
  label: { w: 58, h: 60, shelf: 48, store: '+2…+6 °C', qr: true, roll: 'plain' }, // вид наклеек один — «Светлый»; roll — рулон: белый, с цветной полосой (band) или с цветным окном (window) из типографии
  // SMS клиентам: выключены, пока владелец не включит; без логина Eskiz — тестовый режим (только журнал)
  sms: {
    on: false, phone: '',
    // каждое сообщение — не больше 2 SMS (134 знака кириллицей), даже с самым длинным именем
    delivery: { on: true, hour: 17, text: 'Здравствуйте, {имя}! Сегодня с 19:00 до 22:00 привезём ваше питание на {дни}. Приятного аппетита! Ritmo, {телефон}' },
    renew: { on: true, hour: 11, days: 2, text: 'Здравствуйте, {имя}! Ваша подписка {рацион} заканчивается {дата}. Будем рады продлить её для вас: {телефон}. Ritmo' },
    welcome: { on: true, text: 'Здравствуйте, {имя}! Спасибо, что выбрали Ritmo. Подписка {рацион} оформлена, первая доставка {доставка} с 19:00 до 22:00.' },
  },
  // кабинет клиента (/my): открыт; наличные курьеру при покупке — выключены; заказ на завтра — до 15:00; новые клиенты могут зарегистрироваться
  cabinet: { on: true, cash: false, cutoff: 15, signup: true },
  // соцсети на сайте: имя аккаунта Instagram и Telegram-канала; пусто — не показываем («Написать в Telegram» — всегда чат с номером)
  social: { instagram: '', telegram: '' },
  // политика конфиденциальности: кто оператор персональных данных (ИП или ООО), ИНН, адрес и e-mail для вопросов о данных
  legal: { name: '', inn: '', addr: '', email: '' },
  // точка кухни: отсюда курьер начинает вечерний маршрут (порядок адресов — public/route.js)
  kitchen: { lat: null, lng: null },
};
/** SMS на узбекском и английском по умолчанию (владелец может заменить в «Настройках»). Узбекская кириллица —
    из латиницы автоматически. Без длинных тире и «ёлочек»: латиница тогда идёт в кодировке GSM — 153 знака в части. */
const SMS_TX = {
  delivery: {
    uz: 'Assalomu alaykum, {имя}! Bugun 19:00-22:00 da {дни} uchun ovqatingizni yetkazamiz. Ritmo, {телефон}',
    en: 'Hello, {имя}! Today from 19:00 to 22:00 we will deliver your meals for {дни}. Enjoy your meal! Ritmo, {телефон}',
  },
  renew: {
    uz: 'Assalomu alaykum, {имя}! {рацион} obunangiz {дата} kuni tugaydi. Uzaytirish uchun: {телефон}. Ritmo',
    en: 'Hello, {имя}! Your {рацион} subscription ends on {дата}. We will be glad to renew it for you: {телефон}. Ritmo',
  },
  welcome: {
    uz: 'Assalomu alaykum, {имя}! {рацион} obunasi rasmiylashtirildi. Birinchi yetkazish: {доставка}, 19:00-22:00. Ritmo',
    en: 'Hello, {имя}! Thank you for choosing Ritmo. Your {рацион} subscription is set up, first delivery on {доставка} from 19:00 to 22:00.',
  },
};
/** Названия рационов для SMS — те же, что в интерфейсе (public/app.js, PL). */
/** Рацион с меткой «Чаще выбирают» на сайте и в кабинете (одна заметная карточка ускоряет выбор). */
const POPULAR = 'bal';
/** План выручки и прибыли на 2027 год по месяцам, млн сум (варианты A и B из «Настроек»).
    Отсюда его берут экран «Деньги» (state.target) и вечерняя сводка в Telegram (server/digest.js). */
const TARGET = {
  // план 2027 после разбора Grow Food: Ritmo Max, лёгкие рационы с марта (+20% к полным), скидки за срок 3/7/12%
  A: { rev: [13.1, 41.6, 77.0, 121.2, 162.3, 193.7, 209.9, 216.6, 230.5, 238.4, 244.8, 250.3], profit: [-6.0, -10.2, -1.1, 8.9, 20.4, 31.9, 31.7, 32.8, 31.2, 33.4, 35.2, 36.7] },
  B: { rev: [10.7, 30.5, 53.6, 75.7, 95.7, 111.4, 123.0, 126.3, 130.7, 133.4, 135.1, 136.7], profit: [-4.1, -3.7, -1.5, 5.5, 11.8, 17.2, 20.9, 21.9, 22.8, 23.5, 23.0, 20.1] },
};
/** План на месяц M (YYYY-MM) в сумах или null, если на этот год плана нет. */
function targetOf(M, variant) { if (+M.slice(0, 4) !== 2027) return null; const t = TARGET[variant] || TARGET.A, m = +M.slice(5, 7); return { rev: t.rev[m - 1] * 1e6, profit: t.profit[m - 1] * 1e6 }; }
const PLAN_N = { mini: 'Ritmo Start', lite: 'Ritmo Lite', bal: 'Ritmo Balance', bal2: 'Ritmo Standard', sport: 'Ritmo Pro', max: 'Ritmo Max', mass: 'Ritmo Ultra', ou: 'Ritmo Duo', brk: 'Ritmo Morning' };

// ---------- общие помощники ----------
function owner(me) { if (me.role !== 'owner') throw err.forbidden('Доступно только владельцу'); }
function roles(me, list) { if (me.role !== 'owner' && !list.includes(me.role)) throw err.forbidden(); }
/** Курьер и повар отмечают только сегодняшнюю работу; прошлые и будущие дни меняет владелец. */
function todayOnly(me, date) {
  if (me.role !== 'owner' && date !== time.today()) throw err.forbidden('Отметки за другие дни меняет только владелец');
}
function bump() {
  db.run("INSERT INTO meta(key, value) VALUES ('rev', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1");
}
const rev = () => parseInt(db.getMeta('rev') || '0', 10);
const b = (v) => (v ? 1 : 0);
const now = () => time.nowIso();
/** Прежние тексты по умолчанию (1.18.0 и 1.18.1): если владелец их не менял, ставим нынешние, вежливые. */
const SMS_OLD = {
  delivery: ['Ritmo: {имя}, сегодня с 19:00 до 22:00 привезём питание на {дни}. Тел.: {телефон}', 'Ritmo: {имя}, привезём питание сегодня 19–22. {телефон}'],
  renew: ['Ritmo: {имя}, подписка {рацион} заканчивается {дата}. Продлить: {телефон}', 'Ritmo: {имя}, подписка до {дата}. Продлить: {телефон}'],
  welcome: ['Ritmo: {имя}, подписка {рацион} оформлена. Первая доставка {доставка} с 19:00 до 22:00.', 'Ritmo: {имя}, подписка оформлена. Привезём {доставка} с 19 до 22'],
};
function smsCfg(x) {
  const D = DEF_CFG.sms, v = x || {}, part = (k) => {
    const o = { ...D[k], ...(v[k] || {}) }; if (SMS_OLD[k].includes(o.text)) o.text = D[k].text;
    // тексты на других языках: пусто — текст по умолчанию (SMS_TX)
    o.tx = { uz: '', en: '', ...((v[k] || {}).tx || {}) };
    return o;
  };
  return { ...D, ...v, delivery: part('delivery'), renew: part('renew'), welcome: part('welcome') };
}
/** Рулон из запроса настроек. Старое поле pre (версия 1.31: да/нет — полоса) понимаем; нет ни того, ни другого — как было. */
function labelRoll(l) {
  if (l.roll !== undefined) { if (!ROLLS.includes(l.roll)) throw err.validation('Рулон наклеек: выберите из списка', ['label.roll']); return l.roll; }
  if (l.pre !== undefined) return l.pre ? 'band' : 'plain';
  return ROLLS.includes(cfg().label.roll) ? cfg().label.roll : 'plain';
}
function cfg() {
  const r = db.get("SELECT value FROM settings WHERE key = 'cfg'");
  const d = r ? JSON.parse(r.value) : {};
  // скидки 3/5/8% из первой версии, которые никто не менял, переходят на новую лесенку
  if (!d.ver && d.disc && Object.keys(OLD_DISC).every((k) => +d.disc[k] === OLD_DISC[k])) delete d.disc;
  return { ...DEF_CFG, ...d, prices: { ...DEF_CFG.prices, ...(d.prices || {}) }, disc: { ...DEF_CFG.disc, ...(d.disc || {}) }, kcal: { ...DEF_CFG.kcal, ...(d.kcal || {}) }, ingPrices: { ...(d.ingPrices || {}) }, label: { ...DEF_CFG.label, ...(d.label || {}) }, sms: smsCfg(d.sms), cabinet: { ...DEF_CFG.cabinet, ...(d.cabinet || {}) }, social: { ...DEF_CFG.social, ...(d.social || {}) }, legal: { ...DEF_CFG.legal, ...(d.legal || {}) }, kitchen: { ...DEF_CFG.kitchen, ...(d.kitchen || {}) } };
}
function menu() {
  const c = cfg();
  // цены, заданные владельцем, только для продуктов, которые есть в меню (старые — например, хека — не показываем)
  const own = Object.fromEntries(Object.entries(c.ingPrices).filter(([k]) => Object.prototype.hasOwnProperty.call(MENU.prices, k)));
  return { days: MENU.days, backup: MENU.backup, backupKcal: MENU.backupKcal, mealKcal: MENU.mealKcal, nutr: MENU.nutr, prices: { ...MENU.prices, ...own } };
}
function client(id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound('Клиент не найден');
  const c = db.get('SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL', id);
  if (!c) throw err.notFound('Клиент не найден');
  return c;
}
function sub(id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw err.notFound('Подписка не найдена');
  const s = db.get('SELECT * FROM subs WHERE id = ? AND deleted_at IS NULL', id);
  if (!s) throw err.notFound('Подписка не найдена');
  return s;
}
const str = (body, key, label, max, min = 0) => V.str(body, key, { label, max, min, required: min > 0 });

/** Оплата привязанной записи: одна действующая оплата на сумму; старые при изменении отменяются. */
function syncPayment(me, kind, refId, shouldPay, amount, method, who, date, reason) {
  const act = db.all('SELECT * FROM payments WHERE kind = ? AND ref_id = ? AND cancelled_at IS NULL', kind, refId);
  const sum = act.reduce((s, p) => s + p.amount, 0);
  if (shouldPay && amount > 0 && act.length === 1 && sum === amount && act[0].method === method) return;
  for (const p of act) db.run('UPDATE payments SET cancelled_at = ?, cancel_reason = ? WHERE id = ?', now(), reason || 'изменение записи', p.id);
  if (shouldPay && amount > 0) {
    db.run('INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      uuid(), date || time.today(), amount, method, kind, refId, who || '', me.id, now());
  }
}

// ---------- состояние для экрана ----------
function state(me) {
  const T = time.today();
  const isO = me.role === 'owner';
  const from = time.addDays(T, -90);
  const to = time.addDays(T, 60);
  const pz = new Map();
  for (const p of db.all('SELECT sub_id, date FROM sub_pauses ORDER BY date')) { if (!pz.has(p.sub_id)) pz.set(p.sub_id, []); pz.get(p.sub_id).push(p.date); }
  const subRows = isO ? db.all('SELECT * FROM subs WHERE deleted_at IS NULL') : db.all('SELECT * FROM subs WHERE deleted_at IS NULL AND start >= ?', time.addDays(T, -70));
  // доставлено и «не дома» по подписке за всё время — приёмы пищи из отметок курьера
  const got = new Map();
  if (isO) for (const r of db.all("SELECT ref_id, status, SUM(days) AS d, SUM(meals) AS m FROM deliveries WHERE kind = 'ev' AND status IN ('ok', 'fail') GROUP BY ref_id, status")) {
    const g = got.get(r.ref_id) || { ok: 0, okDays: 0, fail: 0, failDays: 0 };
    if (r.status === 'ok') Object.assign(g, { ok: r.m, okDays: r.d }); else Object.assign(g, { fail: r.m, failDays: r.d });
    got.set(r.ref_id, g);
  }
  const subs = subRows.map((s) => {
    const o = { id: s.id, client_id: s.client_id, plan: s.plan, days: s.days, start: s.start, trial: !!s.trial, stop_at: s.stop_at, fe: s.first_eve || null, pauses: pz.get(s.id) || [], sun: !!s.sun }; // sun — кухне и курьеру тоже: дни питания с воскресеньями
    if (isO) Object.assign(o, { src: s.src || '', goal: s.goal, price: s.price, paid: !!s.paid, pay_method: s.pay_method, collect: s.collect, carry: s.carry || 0, note: s.note, created_at: s.created_at, demo: !!s.demo, prev_id: s.prev_id || null, next_id: s.next_id || null, got: got.get(s.id) || { ok: 0, okDays: 0, fail: 0, failDays: 0 } });
    else if (me.role === 'courier' && s.collect > 0) o.collect = s.collect; // в том числе доплата за смену рациона в оплаченной подписке
    return o;
  });
  const needed = new Set(subs.map((s) => s.client_id));
  // кабинет клиента: когда заходил (по номеру телефона) и включены ли push-уведомления
  const seen = new Map(), pushOn = new Set();
  if (isO) {
    for (const r of db.all('SELECT phone, max(last_seen_at) AS t FROM client_sessions GROUP BY phone')) seen.set(r.phone, r.t);
    for (const r of db.all('SELECT DISTINCT phone FROM push_subs')) pushOn.add(r.phone);
  }
  const clients = db.all('SELECT * FROM clients WHERE deleted_at IS NULL').filter((c) => isO || needed.has(c.id)).map((c) => {
    const pn = isO ? sms.normPhone(c.phone) : null;
    if (isO) return { cab: pn && seen.has(pn) ? { seen: seen.get(pn), push: pushOn.has(pn) } : null, credit: c.credit || 0, id: c.id, name: c.name, first_name: c.first_name, last_name: c.last_name, phone: c.phone, district: c.district, addr: c.addr, mark: c.mark, lat: c.lat, lng: c.lng, sex: c.sex, birth_year: c.birth_year, height_cm: c.height_cm, weight_kg: c.weight_kg, activity: c.activity, life: c.life || '', sports: A.clean(c.sports), goal: c.goal, swaps: swapsOf(c), src: c.src, promo: c.promo, excl: c.excl, note: c.note, created_at: c.created_at, demo: !!c.demo, sms_off: !!c.sms_off, pref_meals: c.pref_meals || '', lang: c.lang || 'ru', fit_at: c.fit_at || null, allergy: c.allergy || '', usual_food: c.usual_food || '', erase_req_at: c.erase_req_at || null };
    const o = { id: c.id, name: c.name, excl: c.excl, swaps: swapsOf(c), district: c.district };
    if (me.role === 'courier') Object.assign(o, { phone: c.phone, addr: c.addr, mark: c.mark, lat: c.lat, lng: c.lng });
    // повар клеит на коробку наклейку с телефоном и адресом клиента
    else if (me.role === 'cook') Object.assign(o, { phone: c.phone, addr: c.addr, mark: c.mark });
    return o;
  });
  const orderRows = isO ? db.all('SELECT * FROM orders WHERE deleted_at IS NULL AND date >= ?', time.addDays(T, -800))
    : []; // разовые заказы убраны в 1.57.0: владельцу — для «Денег» за прошлые месяцы
  const orders = orderRows.map((o) => {
    const r = { id: o.id, date: o.date, who: o.who, channel: o.channel, lunch: o.lunch, snack: o.snack, iftar: o.iftar, deliver: !!o.deliver };
    if (isO) Object.assign(r, { total: o.total, addr: o.addr, lat: o.lat, lng: o.lng, phone: o.phone, paid: !!o.paid, pay_method: o.pay_method, note: o.note, demo: !!o.demo });
    else if (me.role === 'courier') Object.assign(r, { addr: o.addr, lat: o.lat, lng: o.lng, phone: o.phone, note: o.note, collect: o.paid ? 0 : o.total });
    return r;
  });
  const out = {
    me: { id: me.id, name: me.name, role: me.role, phone: me.phone, must_change_password: !!me.must_change_password },
    today: T, now: now(), rev: rev(), cfg: cfg(), menu: menu(), clients, subs, orders,
    pool: isO ? db.all('SELECT date, item, brought, sold, written_off, demo FROM pool_days WHERE date >= ?', time.addDays(T, -800)) : [], // витрина Ocean — только история
  };
  if (isO || me.role === 'courier') out.deliveries = db.all('SELECT date, kind, ref_id, status, note, cash, cash_accepted, days, meals, updated_at FROM deliveries WHERE date BETWEEN ? AND ?', from, to);
  if (isO) out.backupDl = db.getMeta('backup_dl_at') || null; // когда владелец последний раз скачал копию базы себе
  if (isO || me.role === 'cook') out.marks = db.all('SELECT date, type, key FROM kitchen_marks WHERE date BETWEEN ? AND ?', from, to);
  if (isO) {
    out.notes = db.all('SELECT id, client_id, date, text FROM client_notes ORDER BY created_at');
    out.reminders = db.all('SELECT client_id, kind, ref_id, date FROM reminders WHERE date >= ? ORDER BY date', time.addDays(T, -120));
    out.payments = db.all('SELECT id, date, amount, method, kind, ref_id, who, cancelled_at, cancel_reason, demo FROM payments WHERE date >= ?', time.addDays(T, -800));
    out.expenses = db.all('SELECT id, date, cat, amount, note, cancelled_at, cancel_reason, demo FROM expenses WHERE date >= ?', time.addDays(T, -800));
    // 2.2.0: расходы за всю историю — суммы по статьям и месяцам считает база, без ограничения по датам
    out.expAll = {
      byCat: db.all('SELECT cat, sum(amount) AS n, count(*) AS k FROM expenses WHERE cancelled_at IS NULL GROUP BY cat ORDER BY n DESC'),
      byMonth: db.all('SELECT substr(date, 1, 7) AS m, sum(amount) AS n FROM expenses WHERE cancelled_at IS NULL GROUP BY m ORDER BY m'),
      first: (db.get('SELECT min(date) AS d FROM expenses WHERE cancelled_at IS NULL') || {}).d || null,
    };
    out.weights = db.all('SELECT client_id, date, kg, waist_cm, by_client FROM weights ORDER BY date');
    out.planHints = require('./planhint').forStaff(); // рацион под новый вес — в карточке клиента
    out.target = TARGET; // план выручки 2027 — «Деньги» и «Сегодня»
  }
  return out;
}

// ---------- клиенты ----------
/** Имя и фамилия — раздельно (first_name, last_name); name = «Имя Фамилия».
    Старые запросы с одним name делятся: первое слово — имя, остальное — фамилия. */
function nameFields(body) {
  const has = (k) => typeof body[k] === 'string' && body[k].trim();
  let first, last;
  if (has('first_name') || has('last_name')) { first = str(body, 'first_name', 'Имя', 60, 1); last = str(body, 'last_name', 'Фамилия', 60); }
  else { const n = str(body, 'name', 'Имя', 120, 1).replace(/\s+/g, ' '); const i = n.indexOf(' '); first = i > 0 ? n.slice(0, i) : n; last = i > 0 ? n.slice(i + 1) : ''; }
  first = first.replace(/\s+/g, ' '); last = last.replace(/\s+/g, ' ');
  return { first_name: first, last_name: last, name: [first, last].filter(Boolean).join(' ') };
}
function clientFields(body) {
  return {
    ...nameFields(body), phone: str(body, 'phone', 'Телефон', 40), district: str(body, 'district', 'Район', 80),
    addr: str(body, 'addr', 'Адрес', 200), mark: str(body, 'mark', 'Ориентир', 200), src: str(body, 'src', 'Источник', 60),
    promo: str(body, 'promo', 'Промокод', 40), excl: str(body, 'excl', 'Исключения', 200), note: str(body, 'note', 'Заметка', 1000),
    geo: geo.read(body, false), sms_off: V.bool(body, 'sms_off', false) ? 1 : 0,
    lang: V.oneOf(body, 'lang', ['', ...i18n.LANGS], { label: 'Язык', def: '' }),
  };
}
function createClient(me, body) {
  owner(me);
  const f = clientFields(body);
  return db.tx(() => {
    const id = uuid(); const t = now();
    const g = f.geo || { lat: null, lng: null };
    db.run('INSERT INTO clients(id, name, first_name, last_name, phone, district, addr, mark, lat, lng, src, promo, excl, note, sms_off, lang, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, f.name, f.first_name, f.last_name, f.phone, f.district, f.addr, f.mark, g.lat, g.lng, f.src, f.promo, f.excl, f.note, f.sms_off, f.lang === 'ru' ? '' : f.lang, t, t);
    bump(); auth.audit(me.id, 'client_create', 'client', id, 'ok');
    return { id };
  });
}
function updateClient(me, id, body) {
  owner(me);
  const cur = client(id);
  const f = clientFields(body);
  const g = f.geo || { lat: cur.lat, lng: cur.lng };
  return db.tx(() => {
    db.run('UPDATE clients SET name=?, first_name=?, last_name=?, phone=?, district=?, addr=?, mark=?, lat=?, lng=?, src=?, promo=?, excl=?, note=?, sms_off=?, lang=?, updated_at=? WHERE id=?',
      f.name, f.first_name, f.last_name, f.phone, f.district, f.addr, f.mark, g.lat, g.lng, f.src, f.promo, f.excl, f.note, f.sms_off, body.lang === undefined ? cur.lang : f.lang === 'ru' ? '' : f.lang, now(), id);
    bump(); return { id };
  });
}
function deleteClient(me, id) {
  owner(me); client(id);
  return db.tx(() => {
    const t = now();
    db.run('UPDATE clients SET deleted_at = ? WHERE id = ?', t, id);
    db.run('UPDATE subs SET deleted_at = ? WHERE client_id = ? AND deleted_at IS NULL', t, id);
    bump(); auth.audit(me.id, 'client_delete', 'client', id, 'ok');
    return { ok: true };
  });
}
function addNote(me, id, body) {
  owner(me); client(id);
  const text = str(body, 'text', 'Заметка', 500, 1);
  return db.tx(() => {
    db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,?,?)', uuid(), id, time.today(), text, me.id, now());
    bump(); return { ok: true };
  });
}

/** Еженедельный опрос: вес и (или) самочувствие одной записью в заметках клиента. */
function checkin(me, id, body) {
  owner(me);
  const c = client(id);
  const raw = body.weight_kg;
  let w = null;
  if (raw !== undefined && raw !== null && raw !== '') {
    w = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d{2,3}([.,]\d+)?\s*$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
    if (!Number.isFinite(w) || w < 30 || w > 300) throw err.validation('Вес: от 30 до 300 кг', { weight_kg: 'range' });
    w = Math.round(w * 10) / 10;
  }
  const text = str(body, 'text', 'Самочувствие', 500);
  if (w === null && !text) throw err.validation('Запишите вес или самочувствие', { text: 'required' });
  const parts = [];
  if (w !== null) {
    if (c.weight_kg == null) parts.push(`Вес: ${kg(w)} кг`);
    else { const d = w - c.weight_kg; parts.push(Math.abs(d) < 0.05 ? `Вес: ${kg(w)} кг, без изменений` : `Вес: ${kg(c.weight_kg)} → ${kg(w)} кг (${d > 0 ? '+' : '−'}${kg(Math.abs(d))})`); }
  }
  if (text) parts.push(text);
  return db.tx(() => {
    if (w !== null) logWeight(id, w);
    db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,?,?)', uuid(), id, time.today(), parts.join(' · '), me.id, now());
    bump(); auth.audit(me.id, 'client_checkin', 'client', id, 'ok');
    return { ok: true, hint: w !== null ? require('./planhint').check(id, { push: true }) : null };
  });
}
/** Отметка «написали клиенту»: опрос, продление, после пробных дней, об оплате (pay); skip — «не продлевает», больше не напоминать. */
function remind(me, body) {
  owner(me);
  const c = client(V.id(body, 'client_id', { label: 'Клиент' }));
  const kind = V.oneOf(body, 'kind', ['week', 'renew', 'trial', 'skip', 'pay'], { label: 'Напоминание' });
  let ref = null;
  if (kind !== 'week') { const s = sub(V.id(body, 'ref_id', { label: 'Подписка' })); if (s.client_id !== c.id) throw err.validation('Подписка другого клиента'); ref = s.id; }
  const T = time.today();
  return db.tx(() => {
    const dup = db.get('SELECT id FROM reminders WHERE client_id = ? AND kind = ? AND date = ? AND (ref_id IS ? OR ref_id = ?)', c.id, kind, T, ref, ref);
    if (!dup) db.run('INSERT INTO reminders(id, client_id, kind, ref_id, date, staff_id, demo, created_at) VALUES (?,?,?,?,?,?,?,?)', uuid(), c.id, kind, ref, T, me.id, c.demo ? 1 : 0, now());
    bump(); return { ok: true };
  });
}
function unremind(me, body) {
  owner(me);
  const c = client(V.id(body, 'client_id', { label: 'Клиент' }));
  const kind = V.oneOf(body, 'kind', ['skip'], { label: 'Напоминание' });
  return db.tx(() => { db.run('DELETE FROM reminders WHERE client_id = ? AND kind = ?', c.id, kind); bump(); return { ok: true }; });
}

const ACTS = ['min', 'low', 'mid', 'high', 'max'];
const A = require('../public/activity.js'); // 2.6.0: работа и быт + виды спорта — общий расчёт с сайтом, кабинетом и программой
const GOALS = ['lose', 'keep', 'gain'];
const ACT_K = { min: 1.2, low: 1.375, mid: 1.55, high: 1.725, max: 1.9 };
/** Норма калорий по Миффлину — Сан Жеору — так же, как в карточке клиента (public/app.js, calc):
    с 2.6.0 — обмен × коэффициент «работы и быта» + спорт в среднем за день (public/activity.js); у старых анкет без
    «работы и быта» — обмен × уровень активности. Похудение — −20% к расходу, но не ниже 1200 (жен.) / 1600 (муж.); набор — +12%.
    Без выбора рациона — для фитнес-трекера (server/fit.js). null — не хватает пола, возраста, роста, веса, активности или цели. */
function bodyNorm(cl) {
  const age = cl && cl.birth_year ? Number(time.today().slice(0, 4)) - cl.birth_year : 0, w = +(cl && cl.weight_kg), h = +(cl && cl.height_cm);
  const fresh = !!(cl && A.LIFE_K[cl.life]);
  if (!cl || !['m', 'f'].includes(cl.sex) || !(age > 0) || !(w > 0) || !(h > 0) || !(fresh || ACT_K[cl.activity]) || !GOALS.includes(cl.goal)) return null;
  const bmr = A.bmrOf(cl.sex, age, h, w);
  const act = fresh ? A.tdee(bmr, cl.life, cl.sports, w) : null;
  const tdee = act ? act.tdee : bmr * ACT_K[cl.activity], k = act ? Math.round(act.pal * 100) / 100 : ACT_K[cl.activity];
  const bmi = w / (h / 100) ** 2, warn = [];
  let goal = cl.goal;
  if (goal === 'lose' && bmi < 18.5) { goal = 'keep'; warn.push('ИМТ ниже 18,5 — худеть не советуем, норма посчитана на поддержание веса.'); }
  if (age < 18) warn.push('Расчёт — для взрослых; до 18 лет норму лучше согласовать с врачом.');
  const floor = cl.sex === 'm' ? 1600 : 1200;
  const target = Math.round((goal === 'lose' ? Math.max(tdee * 0.8, floor) : goal === 'gain' ? tdee * 1.12 : tdee) / 10) * 10;
  return { age, bmr: Math.round(bmr), k, tdee: Math.round(tdee / 10) * 10, bmi, target, goal, floor, warn, act, how: act ? A.explain(bmr, act) : [] };
}
/** Активность из анкеты: новая (life + sports) или старый уровень (activity) — для сохранения клиента.
    В activity у новой анкеты пишем уровень по итоговому коэффициенту: он нужен направлению «Спорт» и старым местам. */
function actFrom(b, { sex, age, height, kg }) {
  if (b.life === undefined || b.life === null || b.life === '') {
    return { life: '', sports: '', activity: V.oneOf(b, 'activity', ACTS, { label: 'Активность' }) };
  }
  const life = V.oneOf(b, 'life', A.LIFE.map((x) => x[0]), { label: 'Работа и быт' });
  const list = A.clean(b.sports);
  if (Array.isArray(b.sports) && b.sports.length > list.length) throw err.validation('Спорт: проверьте, сколько раз в неделю и минут', { sports: 'range' });
  const t = A.tdee(A.bmrOf(sex, age, height, kg), life, list, kg);
  return { life, sports: list.length ? JSON.stringify(list) : '', activity: A.level(t.pal) };
}
/** Норма калорий и рацион на весь день под неё: для похудения — самый сытный не выше нормы, для набора — самый лёгкий не ниже,
    для поддержания — ближайший (так же, как pickPlan в public/app.js). */
function kcalNorm(cl, c = cfg()) {
  const n = bodyNorm(cl);
  if (!n) return null;
  const { target, goal } = n;
  const plans = PLANS.filter((k) => MEALS_N[k] >= 4 && +c.kcal[k] > 0 && +c.prices[k] > 0).map((k) => ({ k, kcal: +c.kcal[k], diff: +c.kcal[k] - target })).sort((a, b) => a.kcal - b.kcal);
  if (!plans.length) return null;
  return { ...n, best: pickAt(plans, target, goal), plans };
}
/** Рацион из plans (по возрастанию калорий) для нормы target и цели goal — правило kcalNorm. */
function pickAt(plans, target, goal) {
  const ps = plans.map((p) => ({ ...p, diff: p.kcal - target }));
  const near = ps.reduce((a, x) => (Math.abs(x.diff) < Math.abs(a.diff) ? x : a));
  const under = ps.filter((p) => p.diff <= 50), over = ps.filter((p) => p.diff >= -50);
  return goal === 'lose' ? (under.length ? under[under.length - 1] : ps[0]) : goal === 'gain' ? (over.length ? over[0] : ps[ps.length - 1]) : near;
}
const kg = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
/** Дневник веса (его видит и клиент в кабинете): одна запись в день; текущий вес клиента — последняя по дате. */
function syncWeight(clientId) {
  const r = db.get('SELECT kg FROM weights WHERE client_id = ? ORDER BY date DESC LIMIT 1', clientId);
  db.run('UPDATE clients SET weight_kg = ?, updated_at = ? WHERE id = ?', r ? r.kg : null, now(), clientId);
}
function logWeight(clientId, w, date = time.today()) {
  db.run(`INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES (?,?,?,?,0,?)
    ON CONFLICT(client_id, date) DO UPDATE SET kg = excluded.kg, by_client = 0`, uuid(), clientId, date, w, now());
  syncWeight(clientId);
}
/** Один раз при запуске 1.21: вес из заметок («Вес: 82,5 → 81 кг») и карточек переносится в дневник веса. */
function fillWeights() {
  if (db.getMeta('weights_filled') === '1') return 0;
  let n = 0;
  const re = /Вес(?: на старте)?: (?:\d{2,3}(?:,\d)? → )?(\d{2,3}(?:,\d)?) кг/;
  const put = (cid, date, w) => { db.run('INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES (?,?,?,?,0,?) ON CONFLICT(client_id, date) DO UPDATE SET kg = excluded.kg', uuid(), cid, date, w, now()); n++; };
  db.tx(() => {
    for (const r of db.all('SELECT client_id, date, text FROM client_notes ORDER BY created_at')) {
      const m = String(r.text).match(re); if (!m) continue;
      const w = Number(m[1].replace(',', '.')); if (w >= 30 && w <= 300) put(r.client_id, r.date, w);
    }
    for (const c of db.all('SELECT id, weight_kg, created_at FROM clients WHERE weight_kg IS NOT NULL')) {
      if (!db.get('SELECT 1 FROM weights WHERE client_id = ?', c.id) && c.weight_kg >= 30 && c.weight_kg <= 300) put(c.id, time.businessDate(c.created_at), c.weight_kg);
    }
    db.setMeta('weights_filled', '1');
  });
  return n;
}
/** Параметры для расчёта калорий. Изменение веса записывается в заметки клиента — видно динамику. */
function saveBody(me, id, body) {
  owner(me);
  const c = client(id);
  const sex = V.oneOf(body, 'sex', ['m', 'f'], { label: 'Пол' });
  const age = V.int(body, 'age', { min: 14, max: 100, label: 'Возраст' });
  const height = V.int(body, 'height_cm', { min: 120, max: 230, label: 'Рост' });
  const raw = body.weight_kg;
  const w = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d{2,3}([.,]\d+)?\s*$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
  if (!Number.isFinite(w) || w < 30 || w > 300) throw err.validation('Вес: от 30 до 300 кг', { weight_kg: 'range' });
  const weight = Math.round(w * 10) / 10;
  const ax = actFrom(body, { sex, age, height, kg: weight });
  const goal = V.oneOf(body, 'goal', GOALS, { label: 'Цель' });
  const birthYear = Number(time.today().slice(0, 4)) - age;
  return db.tx(() => {
    db.run('UPDATE clients SET sex=?, birth_year=?, height_cm=?, weight_kg=?, activity=?, life=?, sports=?, goal=?, updated_at=? WHERE id=?', sex, birthYear, height, weight, ax.activity, ax.life, ax.sports, goal, now(), id);
    let text = '';
    if (c.weight_kg == null) text = `Вес на старте: ${kg(weight)} кг`;
    else if (Math.abs(c.weight_kg - weight) >= 0.05) { const d = weight - c.weight_kg; text = `Вес: ${kg(c.weight_kg)} → ${kg(weight)} кг (${d > 0 ? '+' : '−'}${kg(Math.abs(d))})`; }
    if (text) { db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,?,?)', uuid(), id, time.today(), text, me.id, now()); logWeight(id, weight); }
    bump(); auth.audit(me.id, 'client_body', 'client', id, 'ok');
    return { ok: true, hint: require('./planhint').check(id, { push: true }) };
  });
}

// ---------- замена блюд ----------
const SWAP_KEYS = new Set(MENU.days.flatMap((d) => d.map(([meal, dish]) => meal + '|' + dish)));
function swapsOf(c) { try { const a = JSON.parse(c.swaps || '[]'); return Array.isArray(a) ? a.filter((k) => SWAP_KEYS.has(k)) : []; } catch { return []; } }
function saveSwaps(me, id, body) {
  owner(me);
  const c = client(id);
  const list = Array.isArray(body.swaps) ? body.swaps : null;
  if (!list) throw err.validation('Список блюд не передан', { swaps: 'required' });
  if (list.length > 40) throw err.validation('Не больше 40 блюд на замену', { swaps: 'max' });
  const bad = list.find((k) => typeof k !== 'string' || !SWAP_KEYS.has(k));
  if (bad !== undefined) throw err.validation('Такого блюда нет в меню', { swaps: 'unknown' });
  const keys = [...new Set(list)].sort();
  return db.tx(() => {
    db.run('UPDATE clients SET swaps = ?, updated_at = ? WHERE id = ?', JSON.stringify(keys), now(), c.id);
    bump(); auth.audit(me.id, 'client_swaps', 'client', c.id, 'ok', { n: keys.length });
    return { ok: true, swaps: keys };
  });
}

// ---------- подписки ----------
function subFields(body, was = null) {
  return {
    plan: V.oneOf(body, 'plan', was && RETIRED.includes(was) ? [...SALE, was] : SALE, { label: 'Рацион' }),
    days: V.int(body, 'days', { min: 1, max: 60, label: 'Дней питания' }),
    start: V.date(body, 'start', { label: 'Первый день' }),
    price: V.int(body, 'price', { min: 0, max: 100000000, label: 'Цена' }),
    note: str(body, 'note', 'Заметка', 500),
    trial: V.bool(body, 'trial', false),
    goal: V.oneOf(body, 'goal', SUB_GOALS, { label: 'Направление', def: '' }),
    sun: V.bool(body, 'sun', false) ? 1 : 0, // питание и в воскресенье (везём в субботу вечером)
  };
}
function createSub(me, body) {
  owner(me);
  const c = client(V.id(body, 'client_id', { label: 'Клиент' }));
  const f = subFields(body);
  if (body.sun === undefined) f.sun = cfg().workdays.includes(0) ? 1 : 0; // старая форма без вопроса — как работает кухня
  const pay = V.oneOf(body, 'pay', ['now', 'courier', 'later', 'balance'], { label: 'Оплата', def: 'later' });
  const method = V.oneOf(body, 'method', METHODS, { label: 'Способ оплаты', def: 'наличные' });
  return db.tx(() => {
    const id = uuid(); const t = now();
    const paid = pay === 'now' && f.price > 0;
    const fe = firstEveOf({ start: f.start, days: f.days, stop_at: null, sun: f.sun }, cfg());
    db.run('INSERT INTO subs(id, client_id, plan, days, start, trial, price, paid, pay_method, collect, note, goal, first_eve, sun, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, c.id, f.plan, f.days, f.start, b(f.trial), f.price, b(paid), pay === 'courier' ? 'наличные' : method, pay === 'courier' ? f.price : 0, f.note, f.goal || GOAL_PLAN[f.plan], fe, f.sun, t, t);
    if (paid) syncPayment(me, 'sub', id, true, f.price, method, c.name);
    // с баланса клиента: сколько есть на балансе; не хватит — остаток будет долгом
    const bal = pay === 'balance' && f.price > 0 ? require('./balance').paySub(id, { staffId: me.id }) : null;
    bump(); auth.audit(me.id, 'sub_create', 'sub', id, 'ok', { plan: f.plan, days: f.days, price: f.price, pay, first_eve: fe });
    return { id, first_eve: fe, ...(bal ? { take: bal.take, left: bal.left } : {}) };
  });
}
function updateSub(me, id, body) {
  owner(me);
  const s = sub(id);
  const f = subFields(body, s.plan);
  if (body.sun === undefined) f.sun = s.sun ? 1 : 0; // старые формы без этого поля — как было
  // воскресенья меняют все дни питания с первого: у начавшейся подписки прошлые дни сдвинулись бы — только до начала
  if (f.sun !== (s.sun ? 1 : 0) && s.start <= time.today()) throw err.validation('Питание в воскресенье можно поменять только до первого дня подписки', { sun: 'started' });
  const fe = f.start === s.start && f.sun === (s.sun ? 1 : 0) ? s.first_eve : firstEveOf({ id, start: f.start, days: f.days, stop_at: s.stop_at, sun: f.sun }, cfg());
  return db.tx(() => {
    db.run('UPDATE subs SET plan=?, days=?, start=?, trial=?, price=?, note=?, goal=?, collect=?, first_eve=?, sun=?, plan_at=?, updated_at=? WHERE id=?',
      f.plan, f.days, f.start, b(f.trial), f.price, f.note, f.goal || s.goal || GOAL_PLAN[f.plan], s.collect > 0 && !s.paid ? f.price : s.collect, fe, f.sun,
      f.plan !== s.plan ? now() : s.plan_at || null, now(), id); // plan_at — для совета «рацион под новый вес»
    if (s.paid) syncPayment(me, 'sub', id, true, f.price, s.pay_method || 'наличные', client(s.client_id).name, null, 'цена подписки изменена');
    bump(); return { id };
  });
}
function pauseSub(me, id, body) {
  owner(me); sub(id);
  const date = V.date(body, 'date', { label: 'Дата' });
  const on = V.bool(body, 'on', true);
  return db.tx(() => {
    if (on) db.run('INSERT OR IGNORE INTO sub_pauses(sub_id, date) VALUES (?, ?)', id, date);
    else db.run('DELETE FROM sub_pauses WHERE sub_id = ? AND date = ?', id, date);
    db.run('UPDATE subs SET updated_at = ? WHERE id = ?', now(), id);
    bump(); return { ok: true };
  });
}
function stopSub(me, id, body) {
  owner(me); sub(id);
  const date = V.date(body, 'date', { label: 'Дата', required: false });
  return db.tx(() => { db.run('UPDATE subs SET stop_at = ?, updated_at = ? WHERE id = ?', date, now(), id); bump(); return { ok: true }; });
}
function paySub(me, id, body) {
  owner(me);
  const s = sub(id);
  const paid = V.bool(body, 'paid', true);
  const method = V.oneOf(body, 'method', METHODS, { label: 'Способ оплаты', def: s.pay_method || 'наличные' });
  return db.tx(() => {
    syncPayment(me, 'sub', id, paid, s.price, method, client(s.client_id).name, null, 'оплата снята');
    db.run('UPDATE subs SET paid = ?, pay_method = ?, collect = 0, updated_at = ? WHERE id = ?', b(paid && s.price > 0), method, now(), id);
    bump(); auth.audit(me.id, paid ? 'sub_paid' : 'sub_unpaid', 'sub', id, 'ok', { amount: s.price, method });
    return { ok: true };
  });
}
function deleteSub(me, id) {
  owner(me); sub(id);
  return db.tx(() => {
    db.run('UPDATE subs SET deleted_at = ? WHERE id = ?', now(), id);
    syncPayment(me, 'sub', id, false, 0, '', '', null, 'подписка удалена');
    bump(); auth.audit(me.id, 'sub_delete', 'sub', id, 'ok');
    return { ok: true };
  });
}

// ---------- поступления и расходы ----------
function createPayment(me, body) {
  owner(me);
  const rid = V.requestId(body);
  const f = { date: V.date(body, 'date', { label: 'Дата' }), amount: V.int(body, 'amount', { min: 1, max: 1000000000, label: 'Сумма' }),
    method: V.oneOf(body, 'method', METHODS, { label: 'Способ' }), who: str(body, 'who', 'От кого', 120, 1) };
  return db.tx(() => {
    const prev = db.get('SELECT id FROM payments WHERE request_id = ?', rid);
    if (prev) return { id: prev.id, replayed: true };
    const id = uuid();
    db.run('INSERT INTO payments(id, request_id, date, amount, method, kind, who, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)', id, rid, f.date, f.amount, f.method, 'other', f.who, me.id, now());
    bump(); auth.audit(me.id, 'payment_create', 'payment', id, 'ok', f);
    return { id };
  });
}
function cancelPayment(me, id, body) {
  owner(me);
  const reason = str(body, 'reason', 'Причина', 200, 1);
  const p = db.get('SELECT * FROM payments WHERE id = ?', id);
  if (!p || p.cancelled_at) throw err.notFound('Поступление не найдено');
  return db.tx(() => {
    db.run('UPDATE payments SET cancelled_at = ?, cancel_reason = ? WHERE id = ?', now(), reason, id);
    if (p.ref_id && (p.kind === 'sub' || p.kind === 'order')) {
      const left = db.get('SELECT count(*) AS n FROM payments WHERE kind = ? AND ref_id = ? AND cancelled_at IS NULL', p.kind, p.ref_id).n;
      if (!left) db.run(`UPDATE ${p.kind === 'sub' ? 'subs' : 'orders'} SET paid = 0, updated_at = ? WHERE id = ?`, now(), p.ref_id);
    }
    bump(); auth.audit(me.id, 'payment_cancel', 'payment', id, 'ok', { reason, amount: p.amount });
    return { ok: true };
  });
}
function createExpense(me, body) {
  owner(me);
  const rid = V.requestId(body);
  const f = { date: V.date(body, 'date', { label: 'Дата' }), cat: V.oneOf(body, 'cat', ECAT, { label: 'Статья' }),
    amount: V.int(body, 'amount', { min: 1, max: 1000000000, label: 'Сумма' }), note: str(body, 'note', 'Заметка', 300) };
  return db.tx(() => {
    const prev = db.get('SELECT id FROM expenses WHERE request_id = ?', rid);
    if (prev) return { id: prev.id, replayed: true };
    const id = uuid();
    db.run('INSERT INTO expenses(id, request_id, date, cat, amount, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?)', id, rid, f.date, f.cat, f.amount, f.note, me.id, now());
    bump(); auth.audit(me.id, 'expense_create', 'expense', id, 'ok', f);
    return { id };
  });
}
function cancelExpense(me, id, body) {
  owner(me);
  const reason = str(body, 'reason', 'Причина', 200, 1);
  const e = db.get('SELECT * FROM expenses WHERE id = ?', id);
  if (!e || e.cancelled_at) throw err.notFound('Расход не найден');
  return db.tx(() => {
    db.run('UPDATE expenses SET cancelled_at = ?, cancel_reason = ? WHERE id = ?', now(), reason, id);
    bump(); auth.audit(me.id, 'expense_cancel', 'expense', id, 'ok', { reason, amount: e.amount });
    return { ok: true };
  });
}

// ---------- доставка, кухня, Ocean ----------
/** Сколько приёмов пищи в дне рациона: Start и Lite без полдника, Duo — обед и ужин, Morning — завтрак и перекус. */
const MEALS_N = { mini: 4, lite: 4, bal: 5, bal2: 5, sport: 5, max: 5, mass: 5, ou: 2, brk: 2 };
const wdOf = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
/** Дни питания, которые по графику R ([{ eve, days }] — как настройка «График доставки») везут вечером E. */
function eveDatesOf(E, R) {
  const r = (R || []).find((x) => x.eve === wdOf(E));
  if (!r) return [];
  return r.days.map((w) => { let d = time.addDays(E, 1); for (let i = 0; i < 7 && wdOf(d) !== w; i++) d = time.addDays(d, 1); return d; }).sort();
}
/** График доставки для дня питания d. Когда график меняют, дни, которые по прежнему графику уже отвезли
    или везут сегодня, остаются при нём: c.dlvPast — [{ until, delivery }], прежний график для дней питания раньше until.
    Так ничего не везём дважды и не пропускаем, а прошлые доставки не пересчитываются. */
function rulesOf(d, c) { for (const p of c.dlvPast || []) if (d < p.until) return p.delivery || []; return c.delivery || []; }
const dlvKey = (R) => { const m = {}; for (const r of R || []) for (const w of r.days || []) m[w] = r.eve; return JSON.stringify(m); };
/** dlvPast после смены графика cur → next: новый график — с первого дня питания, который по прежнему графику
    ещё не везли и сегодня не везут, а по новому его вечер ещё впереди. */
function dlvPastFor(cur, next, T = time.today()) {
  const keep = (cur.dlvPast || []).filter((p) => p && p.until > time.addDays(T, -120));
  if (dlvKey(cur.delivery) === dlvKey(next.delivery)) return keep;
  const nx = { ...next, dlvPast: [] };
  let from = time.addDays(T, 1);
  for (let i = 1; i <= 10; i++) {
    const d = time.addDays(T, i), a = schedEveOf(d, cur), b = schedEveOf(d, nx);
    if ((a && a <= T) || (b && b <= T)) from = time.addDays(d, 1);
  }
  const out = keep.map((p) => ({ until: p.until < from ? p.until : from, delivery: p.delivery })).filter((p, i, a) => i === 0 || p.until > a[i - 1].until);
  if (!out.length || out[out.length - 1].until < from) out.push({ until: from, delivery: cur.delivery || [] });
  return out.slice(-12);
}
/** График «каждый вечер — на завтра» для дней питания work; воскресным вечером не возим — в субботу и на понедельник. */
function dailyRules(work) {
  const by = new Map();
  for (const w of [...work].sort()) { let e = (w + 6) % 7; if (e === 0) e = 6; if (!by.has(e)) by.set(e, []); by.get(e).push(w); }
  return [...by].map(([eve, days]) => ({ eve, days: days.sort() }));
}
/** 1.58.0: доставка каждый вечер вместо «через день сразу на 2 дня». Сохранённый график переводим один раз
    при запуске — по тем же правилам, что и смену в «Настройках». */
function dailyOnce(T = time.today()) {
  if (db.get("SELECT 1 FROM settings WHERE key = 'dlv_daily'")) return false;
  const r = db.get("SELECT value FROM settings WHERE key = 'cfg'");
  return db.tx(() => {
    db.run("INSERT INTO settings(key, value, updated_at) VALUES ('dlv_daily', '1', ?)", now());
    if (!r) return false;
    const cur = cfg(), d = JSON.parse(r.value), delivery = dailyRules(cur.workdays);
    if (dlvKey(cur.delivery) === dlvKey(delivery)) return false;
    d.dlvPast = dlvPastFor(cur, { ...cur, delivery }, T); d.delivery = delivery;
    db.run("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'cfg'", JSON.stringify(d), now());
    bump(); auth.audit(null, 'settings', 'settings', 'cfg', 'ok', { delivery: 'daily', from: d.dlvPast[d.dlvPast.length - 1].until });
    return d.dlvPast[d.dlvPast.length - 1].until;
  });
}
/** День питания для подписки: рабочий день кухни; воскресенье — только у тех, кто его выбрал (s.sun),
    даже если кухня в воскресенье работает. Если по настройкам воскресенье выходной — везём его в субботу (schedEveOf). */
const eatsOn = (s, d, c) => (wdOf(d) === 0 ? !!(s && s.sun) : c.workdays.includes(wdOf(d)));
/** Дни питания подписки — как в программе: рабочие дни (и воскресенья, если выбраны) с начала, без пауз, до остановки. */
function eatDaysOf(s, c) {
  const pz = new Set(db.all('SELECT date FROM sub_pauses WHERE sub_id = ?', s.id || '').map((p) => p.date));
  const out = []; let d = s.start, g = 0;
  while (out.length < s.days && g++ < 500) { if (s.stop_at && d >= s.stop_at) break; if (eatsOn(s, d, c) && !pz.has(d)) out.push(d); d = time.addDays(d, 1); }
  return out;
}
/** Вечер, когда по графику везут день питания d: ближайший за 1–7 дней до него.
    Воскресенье (кухня в этот день не работает) везём вместе со следующим рабочим днём — в субботу вечером; если тот вечер не раньше воскресенья — накануне. */
function schedEveOf(d, c) {
  const R = rulesOf(d, c);
  for (let i = 1; i <= 7; i++) { const e = time.addDays(d, -i); if (eveDatesOf(e, R).includes(d)) return e; }
  if (c.workdays.includes(wdOf(d))) return null;
  let n = time.addDays(d, 1); for (let i = 0; i < 7 && !c.workdays.includes(wdOf(n)); i++) n = time.addDays(n, 1);
  const Rn = rulesOf(n, c);
  for (let i = 1; i <= 7; i++) { const e = time.addDays(n, -i); if (eveDatesOf(e, Rn).includes(n)) return e < d ? e : time.addDays(d, -1); }
  return time.addDays(d, -1);
}
/** Вечер доставки дня питания подписки: если по графику он раньше первой доставки (first_eve) — везём в first_eve. */
function eveOfSub(s, d, c) { const E = schedEveOf(d, c); return s.first_eve && d > s.first_eve && (!E || E < s.first_eve) ? s.first_eve : E; }
/** Первая доставка новой подписки: если вечер, когда по графику везут её первый день, уже прошёл, везём сегодня вечером. */
function firstEveOf(sub, c) {
  const T = time.today(), d0 = eatDaysOf({ ...sub, id: sub.id || '' }, c)[0];
  if (!d0 || d0 <= T) return null;
  const E = schedEveOf(d0, c);
  return !E || E < T ? T : null;
}
/** Что лежит в сумке курьера для подписки в доставке вечера E: дни питания и приёмы пищи. */
function bagOf(s, E, c = cfg()) {
  const days = eatDaysOf(s, c).filter((d) => eveOfSub(s, d, c) === E).length;
  return { days, meals: days * (MEALS_N[s.plan] || 5) };
}
/** Отметки, поставленные до версии 1.15, не знали, что было в сумке: досчитываем один раз при запуске. */
function fillBags() {
  const rows = db.all("SELECT d.date, d.ref_id, s.* FROM deliveries d JOIN subs s ON s.id = d.ref_id WHERE d.kind = 'ev' AND d.status <> '' AND d.days = 0");
  if (!rows.length) return 0;
  const c = cfg(); let n = 0;
  db.tx(() => { for (const r of rows) { const b = bagOf({ ...r, id: r.ref_id }, r.date, c); if (b.days) { db.run("UPDATE deliveries SET days = ?, meals = ? WHERE date = ? AND kind = 'ev' AND ref_id = ?", b.days, b.meals, r.date, r.ref_id); n++; } } });
  return n;
}
/** Точка на карте для клиента или заказа — только владелец. */
function setPoint(me, body) {
  owner(me);
  const kind = V.oneOf(body, 'kind', ['client', 'kitchen'], { label: 'Тип' });
  if (kind === 'kitchen') {
    // точка кухни сохраняется сразу, как только её выбрали (карта, GPS, ссылка) или убрали, — без «Сохранить настройки»
    const g = geo.read(body, false) || { lat: null, lng: null };
    return db.tx(() => {
      const r = db.get("SELECT value FROM settings WHERE key = 'cfg'"), d = r ? JSON.parse(r.value) : {};
      d.kitchen = g;
      db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", JSON.stringify(d), now());
      bump(); auth.audit(me.id, 'geo_set', 'kitchen', 'cfg', 'ok', { lat: g.lat, lng: g.lng });
      return { ok: true, lat: g.lat, lng: g.lng };
    });
  }
  const id = V.id(body, 'id', { label: 'Запись' });
  const g = geo.read(body, true);
  client(id);
  return db.tx(() => {
    db.run('UPDATE clients SET lat = ?, lng = ?, updated_at = ? WHERE id = ?', g.lat, g.lng, now(), id);
    bump(); auth.audit(me.id, 'geo_set', kind, id, 'ok', { lat: g.lat, lng: g.lng });
    return { ok: true, lat: g.lat, lng: g.lng };
  });
}
/** Отметка доставки. В доставке вечера сервер сам считает, сколько дней питания и приёмов пищи было в сумке:
    из этого в карточке клиента складываются «доставлено» и «осталось». */
function setDelivery(me, body) {
  roles(me, ['courier']);
  const date = V.date(body, 'date', { label: 'Дата' });
  todayOnly(me, date);
  const kind = V.oneOf(body, 'kind', ['ev'], { label: 'Тип' }); // утренние доставки заказов убраны в 1.57.0
  const ref = V.id(body, 'ref_id', { label: 'Запись' });
  const s = sub(ref);
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  return db.tx(() => {
    const cur = db.get('SELECT * FROM deliveries WHERE date = ? AND kind = ? AND ref_id = ?', date, kind, ref) || { status: '', note: '', cash: 0, cash_accepted: 0, days: 0, meals: 0 };
    const status = has('status') ? V.oneOf(body, 'status', ['', 'ok', 'fail'], { label: 'Статус', def: '' }) : cur.status;
    const note = has('note') ? str(body, 'note', 'Комментарий', 300) : cur.note;
    let cash = cur.cash;
    if (has('cash')) {
      if (cur.cash_accepted) throw err.conflict('cash_accepted', 'Деньги уже приняты владельцем в кассу');
      cash = V.int(body, 'cash', { min: 0, max: 100000000, label: 'Сумма' });
    }
    const bag = s ? bagOf(s, date) : { days: 0, meals: 0 };
    db.run(`INSERT INTO deliveries(date, kind, ref_id, status, note, cash, cash_accepted, staff_id, updated_at, days, meals) VALUES (?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(date, kind, ref_id) DO UPDATE SET status = excluded.status, note = excluded.note, cash = excluded.cash, staff_id = excluded.staff_id, updated_at = excluded.updated_at,
              days = excluded.days, meals = excluded.meals`,
      date, kind, ref, status, note, cash, cur.cash_accepted, me.id, now(), bag.days, bag.meals);
    bump();
    // курьер отметил «доставлено» — клиенту в кабинет и push: что привезли и сколько осталось
    // (исправление старых отметок задним числом уведомлений не шлёт)
    if (s && status === 'ok' && cur.status !== 'ok' && bag.days && date >= time.addDays(time.today(), -1)) {
      const c = cfg(), ds = eatDaysOf(s, c), got = ds.filter((d) => eveOfSub(s, d, c) === date), left = ds.filter((d) => { const E = eveOfSub(s, d, c); return E && E > date; }).length;
      // push — через 15 секунд: курьер успевает нажать «Вернуть», если отметил не тот адрес (запись в кабинете — сразу)
      notices.notifyLater(s.client_id, { kind: 'delivered', ref: `${s.id}|${date}`, title: 'Питание доставлено',
        body: `Привезли «${PLAN_N[s.plan] || ''}» на ${daysTxt(got)}.${left ? ` Осталось доставить ${left} ${left === 1 ? 'день' : left < 5 ? 'дня' : 'дней'}.` : ' Это последняя доставка по подписке.'} Приятного аппетита!` }, Math.max(0, Number(process.env.PP_UNDO_PUSH_MS || 15000)));
    }
    // отметку «доставлено» сняли («Вернуть» или исправление) — уведомление о доставке убираем, а неотправленный push отменяем
    if (s && cur.status === 'ok' && status !== 'ok') notices.retract(s.client_id, 'delivered', `${s.id}|${date}`);
    return { ok: true, days: bag.days, meals: bag.meals };
  });
}
function acceptCash(me, body) {
  owner(me);
  const date = V.date(body, 'date', { label: 'Дата' });
  const ref = V.id(body, 'ref_id', { label: 'Подписка' });
  const s = sub(ref);
  return db.tx(() => {
    const d = db.get("SELECT * FROM deliveries WHERE date = ? AND kind = 'ev' AND ref_id = ?", date, ref);
    if (!d || d.cash <= 0) throw err.conflict('no_cash', 'Курьер не отмечал получение денег');
    if (d.cash_accepted) return { ok: true, replayed: true };
    // уже оплаченная подписка, курьер вёз доплату (смена рациона) — добавляем оплату, прежнюю не трогаем
    if (s.paid) db.run('INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)', uuid(), date, d.cash, 'наличные', 'sub', ref, client(s.client_id).name, me.id, now());
    else syncPayment(me, 'sub', ref, true, d.cash, 'наличные', client(s.client_id).name, date, 'приём наличных');
    db.run(`UPDATE subs SET paid = 1, pay_method = CASE WHEN paid = 1 THEN pay_method ELSE 'наличные' END, collect = 0, updated_at = ? WHERE id = ?`, now(), ref);
    db.run("UPDATE deliveries SET cash_accepted = 1, updated_at = ? WHERE date = ? AND kind = 'ev' AND ref_id = ?", now(), date, ref);
    bump(); auth.audit(me.id, 'cash_accept', 'sub', ref, 'ok', { amount: d.cash, date });
    return { ok: true };
  });
}
function setMark(me, body) {
  roles(me, ['cook']);
  const date = V.date(body, 'date', { label: 'Дата' });
  todayOnly(me, date);
  // done — блюдо готово, bought — продукт куплен, pack — контейнер разложен и закрыт (1.65.0; «все» шлёт сразу несколько ключей)
  const type = V.oneOf(body, 'type', ['done', 'bought', 'pack'], { label: 'Тип' });
  const keys = type === 'pack' && Array.isArray(body.keys) ? body.keys : [body.key];
  if (!keys.length || keys.length > 60) throw err.validation('Ключ: от 1 до 60');
  const list = keys.map((k) => str({ k }, 'k', 'Ключ', 160, 1));
  const on = V.bool(body, 'on', true);
  return db.tx(() => {
    for (const key of list) {
      if (on) db.run('INSERT OR REPLACE INTO kitchen_marks(date, type, key, staff_id, updated_at) VALUES (?,?,?,?,?)', date, type, key, me.id, now());
      else db.run('DELETE FROM kitchen_marks WHERE date = ? AND type = ? AND key = ?', date, type, key);
    }
    bump(); return { ok: true };
  });
}

// ---------- SMS клиентам ----------
const MONS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const dmy = (d) => `${+d.slice(8, 10)} ${MONS[+d.slice(5, 7) - 1]}`;
const daysTxt = (ds) => (ds.length === 1 ? dmy(ds[0]) : ds.slice(0, -1).map((d) => +d.slice(8, 10)).join(', ') + ' и ' + dmy(ds[ds.length - 1]));
/** Подставляет {имя}, {рацион}, {дата}, {дни}, {доставка}, {телефон} в текст шаблона. */
function smsFill(text, v) { return String(text).replace(/\{([а-яё]+)\}/gi, (m, k) => (v[k.toLowerCase()] != null ? String(v[k.toLowerCase()]) : m)).replace(/\s+/g, ' ').trim(); }
/** Имя в соцсети из того, что вписал владелец: «@ritmo.food», «instagram.com/ritmo.food/», «https://t.me/ritmo_food». */
function socialName(v, host, re, msg) {
  const s = String(v == null ? '' : v).trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(host, '').replace(/^@/, '').replace(/[/?#].*$/, '');
  if (!s) return '';
  if (!re.test(s)) throw err.validation(msg);
  return s;
}
function socialCfg(b) {
  if (!b || typeof b !== 'object') return cfg().social;
  return {
    instagram: socialName(b.instagram, /^instagram\.com\//i, /^[A-Za-z0-9._]{1,30}$/, 'Instagram: имя аккаунта — латиница, цифры, точка и _, до 30 знаков (например, ritmo_uz)'),
    telegram: socialName(b.telegram, /^(t|telegram)\.me\//i, /^[A-Za-z][A-Za-z0-9_]{3,31}$/, 'Telegram: имя канала — латиница, цифры и _, от 4 до 32 знаков (например, ritmo_uz)'),
  };
}
/** Оператор персональных данных для политики конфиденциальности: название ИП или ООО, ИНН, адрес, e-mail. */
function legalCfg(b) {
  if (!b || typeof b !== 'object') return cfg().legal || DEF_CFG.legal;
  const t = (k, max) => (typeof b[k] === 'string' ? b[k].replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const inn = t('inn', 20).replace(/\s/g, ''), email = t('email', 120);
  if (inn && !/^\d{9,14}$/.test(inn)) throw err.validation('ИНН: 9 цифр (у ИП — ПИНФЛ, 14 цифр)');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err.validation('E-mail для вопросов о данных: проверьте адрес');
  return { name: t('name', 160), inn, addr: t('addr', 200), email };
}
function smsPhone(c) {
  if (c.sms.phone) return c.sms.phone;
  const o = db.get("SELECT phone FROM staff WHERE role = 'owner' ORDER BY created_at LIMIT 1");
  return o ? o.phone : '';
}
const SMS_MAX = 134; // не больше 2 SMS кириллицей (по 67 знаков в каждой части длинного сообщения)
const NAME_MAX = 12;
const firstName = (n) => (String(n || '').trim().split(/\s+/)[0] || '').slice(0, NAME_MAX);
const telShort = (p) => String(p || '').replace(/[^\d+]/g, '');
/** Длина SMS с самыми длинными подстановками: имя 12 букв, «Ritmo Standard», «30, 31 и 1 янв». */
function smsWorst(text, phone) {
  return smsFill(text, { имя: 'Ш'.repeat(NAME_MAX), рацион: 'Ritmo Standard', дата: '26 сен', дни: '30, 31 и 1 янв', доставка: '26 сен', телефон: telShort(phone) }).length;
}
const SMS_MAX_GSM = 306; // латиница без особых знаков: 2 части по 153
const smsMax = (t) => (/[^\x00-\x7F]/.test(t) ? SMS_MAX : SMS_MAX_GSM);
/** Проверка шаблона на языке lang с самыми длинными подстановками: длина и предел для 2 SMS. */
function smsCheckLang(tpl, phone, lang) {
  const l = i18n.norm(lang);
  const t = smsText({ x: { text: tpl, tx: { uz: tpl, en: tpl } } }, 'x', l === 'uzc' ? 'uz' : l, { имя: 'Ш'.repeat(NAME_MAX), рацион: 'Ritmo Standard', дата: '26 сен', дни: '30, 31 и 1 янв', доставка: '26 сен', телефон: telShort(phone) });
  const out = l === 'uzc' ? i18n.toCyr(t) : t;
  return { len: out.length, max: smsMax(out) };
}
/** Страховка при отправке: не длиннее 2 SMS (134 знака кириллицей, 306 латиницей) — обрезаем по слову. */
function smsFit(text) {
  const t = String(text).trim(), max = smsMax(t); if (t.length <= max) return t;
  const cut = t.slice(0, max), sp = cut.lastIndexOf(' ');
  return (sp > 40 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–—-]+$/, '');
}
/** Отправить одно SMS и записать в журнал. С тем же kind и ref второе не уходит (уникальный индекс). */
async function smsSend({ kind, ref = '', client: cl = null, phone, text: raw, staff = null, logText = null }) {
  const id = uuid(), text = smsFit(raw);
  try {
    db.run("INSERT INTO sms_log(id, created_at, client_id, kind, ref, phone, text, status, staff_id) VALUES (?,?,?,?,?,?,?,'sending',?)", id, now(), cl ? cl.id : null, kind, ref, phone || '', logText || text, staff);
  } catch (e) { if (/UNIQUE/i.test(e.message)) return { skipped: true }; throw e; }
  try {
    const r = await sms.send(phone, text);
    db.run('UPDATE sms_log SET status = ?, provider_id = ? WHERE id = ?', r.status, r.id, id);
    return { id, status: r.status };
  } catch (e) {
    db.run("UPDATE sms_log SET status = 'error', error = ? WHERE id = ?", String(e.message || e).slice(0, 300), id);
    return { id, status: 'error', error: String(e.message || e) };
  }
}
/** Что пора отправить сейчас (час по Ташкенту hh). Демо-клиенты и отказавшиеся от SMS не получают ничего. */
/** Шаблон SMS на языке клиента: русский — из настроек, узбекский и английский — из настроек или по умолчанию. */
function smsTpl(S, k, lang) {
  const l = i18n.norm(lang);
  if (l === 'ru') return S[k].text;
  const base = l === 'uzc' ? 'uz' : l, t = (S[k].tx && S[k].tx[base]) || SMS_TX[k][base];
  return l === 'uzc' ? i18n.toCyr(t) : t;
}
/** Кириллица → латиница для имени в SMS на узбекском (латиница) и английском: «Нигора» → «Nigora». */
const LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h' };
function toLat(w) {
  return String(w).replace(/[А-Яа-яЁёЎўҚқҒғҲҳ]/g, (ch, i, str) => {
    const lo = ch.toLowerCase(); let r = LAT[lo] ?? lo;
    if (lo === 'е' && (i === 0 || /[аеёиоуыэюяў\s]/i.test(str[i - 1]))) r = 'ye';
    return ch !== lo ? r.charAt(0).toUpperCase() + r.slice(1) : r;
  });
}
/** Подстановки SMS на языке клиента: даты и дни — на его языке, имя — латиницей для латинских языков. */
function smsVars(lang, v) {
  const l = i18n.norm(lang), o = { ...v };
  if (l === 'ru') return o;
  for (const k of ['дата', 'дни', 'доставка']) if (o[k] != null) o[k] = i18n.tr(String(o[k]), l);
  if ((l === 'uz' || l === 'en') && o.имя) o.имя = toLat(o.имя);
  return o;
}
function smsText(S, k, lang, v) {
  const l = i18n.norm(lang), t = smsFill(smsTpl(S, k, l), smsVars(l, v));
  return l === 'uz' || l === 'en' ? i18n.smsSafe(t) : t;
}
function smsDue(c, T, hh) {
  const S = c.sms, out = [], phone = smsPhone(c);
  const cls = new Map(db.all('SELECT * FROM clients WHERE deleted_at IS NULL AND demo = 0 AND sms_off = 0').filter((x) => sms.normPhone(x.phone)).map((x) => [x.id, x]));
  const subs = db.all('SELECT * FROM subs WHERE deleted_at IS NULL AND demo = 0 AND start >= ?', time.addDays(T, -120)).filter((s) => cls.has(s.client_id));
  const vars = (cl, s, x) => ({ имя: firstName(cl.first_name || cl.name), рацион: PLAN_N[s.plan] || '', телефон: telShort(phone), ...x });
  if (S.delivery.on && hh >= S.delivery.hour) {
    for (const s of subs) {
      const ds = eatDaysOf(s, c).filter((d) => eveOfSub(s, d, c) === T); if (!ds.length) continue;
      const cl = cls.get(s.client_id);
      out.push({ kind: 'delivery', ref: `${s.id}|${T}`, client: cl, phone: cl.phone, text: smsText(S, 'delivery', cl.lang, vars(cl, s, { дни: daysTxt(ds) })) });
    }
  }
  if (S.renew.on && hh >= S.renew.hour) for (const s of subs) {
    if (s.trial) continue;
    const ds = eatDaysOf(s, c); if (!ds.length) continue;
    if (ds.filter((d) => d > T).length !== S.renew.days) continue;
    // уже продлил или отмечен «не продлевает» — не пишем
    if (subs.some((x) => x.client_id === s.client_id && x.id !== s.id && x.start > s.start)) continue;
    if (db.get("SELECT 1 FROM reminders WHERE kind = 'skip' AND ref_id = ?", s.id)) continue;
    const cl = cls.get(s.client_id);
    out.push({ kind: 'renew', ref: s.id, client: cl, phone: cl.phone, text: smsText(S, 'renew', cl.lang, vars(cl, s, { дата: dmy(ds[ds.length - 1]) })) });
  }
  if (S.welcome.on) {
    const since = new Date(Date.parse(now()) - 86400000).toISOString();
    for (const s of subs) {
      if (s.created_at < since) continue;
      const ds = eatDaysOf(s, c); if (!ds.length || ds[0] < T) continue;
      const E = eveOfSub(s, ds[0], c);
      const cl = cls.get(s.client_id);
      out.push({ kind: 'welcome', ref: s.id, client: cl, phone: cl.phone, text: smsText(S, 'welcome', cl.lang, vars(cl, s, { доставка: dmy(E || ds[0]), дата: dmy(ds[ds.length - 1]) })) });
    }
  }
  return out;
}
let smsBusy = false;
/** Раз в минуту из планировщика: с 9:00 до 21:00 по Ташкенту отправляет то, что пора. hour — для тестов. */
async function smsTick(opts = {}) {
  const c = cfg(); if (!c.sms.on || smsBusy) return 0;
  const hh = opts.hour ?? new Date(Date.parse(now()) + 5 * 3600000).getUTCHours();
  if (hh < 9 || hh >= 21) return 0;
  smsBusy = true; let n = 0;
  try { for (const job of smsDue(c, time.today(), hh)) { const r = await smsSend(job); if (!r.skipped) n++; } } finally { smsBusy = false; }
  return n;
}
/** Экран SMS в настройках: режим, баланс, журнал. */
async function smsState(me) {
  owner(me);
  let bal = null, balErr = '';
  try { bal = await sms.balance(); } catch (e) { balErr = String(e.message || e); }
  const log = db.all(`SELECT l.created_at, l.kind, l.phone, l.text, l.status, l.error, c.name FROM sms_log l LEFT JOIN clients c ON c.id = l.client_id
    ORDER BY l.created_at DESC LIMIT 200`); // в настройках — в прокручиваемом окне, карточка не растёт
  const langs = {}; for (const r of db.all("SELECT lang, COUNT(*) n FROM clients WHERE deleted_at IS NULL AND demo = 0 AND lang != '' GROUP BY lang")) langs[r.lang] = r.n;
  const defaults = {}; for (const k of Object.keys(SMS_TX)) defaults[k] = { uz: SMS_TX[k].uz, en: SMS_TX[k].en };
  return { mode: sms.mode(), from: sms.sender(), balance: bal, balanceError: balErr, log, defaults, langs };
}
/** Проверка: SMS на номер владельца (или указанный). Тестовый аккаунт Eskiz пропускает только «Это тест от Eskiz». */
async function smsTest(me, body) {
  owner(me);
  const phone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : me.phone;
  if (!sms.normPhone(phone)) throw err.validation('Неверный номер телефона', { phone: 'format' });
  const text = typeof body.text === 'string' && body.text.trim() ? body.text.trim() : 'Это тест от Eskiz';
  if (text.length > SMS_MAX) throw err.validation(`Текст длиннее ${SMS_MAX} знаков`, { text: 'max' });
  const r = await smsSend({ kind: 'test', phone, text, staff: me.id });
  if (r.status === 'error') throw err.conflict('sms_error', r.error);
  return r;
}

// ---------- настройки ----------
function saveSettings(me, body) {
  owner(me);
  const num = (v, min, max, label) => { const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw err.validation(`${label}: от ${min} до ${max}`); return n; };
  const ints = (v) => (Array.isArray(v) ? v : []).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6);
  const p = body.prices || {}; const d = body.disc || {}; const cur0 = cfg();
  const out = {
    brand: str(body, 'brand', 'Название', 60, 1),
    variant: V.oneOf(body, 'variant', ['A', 'B'], { label: 'Вариант' }),
    menuStart: V.date(body, 'menuStart', { label: 'Начало цикла меню' }),
    prices: Object.fromEntries(Object.keys(DEF_CFG.prices).map((k) => [k, Math.round(num(p[k] ?? cur0.prices[k], 0, 10000000, 'Цена'))])),
    disc: Object.fromEntries(['6', '12', '24'].map((k) => [k, num(d[k], 0, 50, 'Скидка')])),
    trialPct: num(body.trialPct ?? DEF_CFG.trialPct, 0, 60, 'Скидка на пробные дни'),
    kcal: Object.fromEntries(Object.keys(DEF_CFG.kcal).map((k) => [k, Math.round(num((body.kcal || {})[k] ?? DEF_CFG.kcal[k], 300, 6000, 'Калорийность рациона'))])),
    workdays: [...new Set(ints(body.workdays))].sort(),
    delivery: (Array.isArray(body.delivery) ? body.delivery : []).map((r) => ({ eve: Number(r && r.eve), days: [...new Set(ints(r && r.days))].sort() }))
      .filter((r) => Number.isInteger(r.eve) && r.eve >= 0 && r.eve <= 6 && r.days.length),
    courierRate: Math.round(num(body.courierRate, 0, 1000000, 'Курьеру за адрес')),
    poolPct: num(body.poolPct ?? cur0.poolPct, 0, 50, 'Процент бассейну'),
    taxLow: num(body.taxLow, 0, 30, 'Налог'), taxHigh: num(body.taxHigh, 0, 30, 'Налог'),
    taxThr: DEF_CFG.taxThr, vatThr: DEF_CFG.vatThr, ver: 2,
    sms: body.sms ? (() => {
      const b = body.sms, D = DEF_CFG.sms, o = (k) => b[k] || {};
      const txt = (k) => (typeof o(k).text === 'string' && o(k).text.trim() ? o(k).text.trim().slice(0, 480) : D[k].text);
      const hour = (k, l) => Math.round(num(o(k).hour ?? D[k].hour, 9, 20, l));
      const phone = typeof b.phone === 'string' ? b.phone.trim().slice(0, 40) : '';
      const ph = phone || smsPhone({ sms: { phone: '' } });
      const tx = (k, lang) => { const v = (o(k).tx || {})[lang]; return typeof v === 'string' ? v.trim().slice(0, 480) : ''; };
      const LN = { uz: 'на узбекском', uzc: 'на узбекском (кириллица)', en: 'на английском' };
      for (const [k, l] of [['delivery', 'Доставка сегодня вечером'], ['renew', 'Подписка заканчивается'], ['welcome', 'Подписка оформлена']]) {
        const n = smsWorst(txt(k), ph);
        if (n > SMS_MAX) throw err.validation(`SMS «${l}» может выйти до ${n} знаков — сократите на ${n - SMS_MAX}, чтобы уложиться в 2 SMS (${SMS_MAX} знака)`);
        for (const lang of ['uz', 'uzc', 'en']) {
          const base = lang === 'uzc' ? 'uz' : lang, own = tx(k, base);
          if (!own) continue;
          const r = smsCheckLang(own, ph, lang);
          if (r.len > r.max) throw err.validation(`SMS «${l}» ${LN[lang]} может выйти до ${r.len} знаков — сократите на ${r.len - r.max}, чтобы уложиться в 2 SMS (${r.max} знаков)`);
        }
      }
      return { on: !!b.on, phone,
        delivery: { on: !!o('delivery').on, hour: hour('delivery', 'Час SMS о доставке'), text: txt('delivery'), tx: { uz: tx('delivery', 'uz'), en: tx('delivery', 'en') } },
        renew: { on: !!o('renew').on, hour: hour('renew', 'Час SMS о продлении'), days: Math.round(num(o('renew').days ?? D.renew.days, 1, 5, 'За сколько дней напоминать о продлении')), text: txt('renew'), tx: { uz: tx('renew', 'uz'), en: tx('renew', 'en') } },
        welcome: { on: !!o('welcome').on, text: txt('welcome'), tx: { uz: tx('welcome', 'uz'), en: tx('welcome', 'en') } } };
    })() : cfg().sms,
    label: (() => { const l = body.label || {}, D = DEF_CFG.label; return {
      w: Math.round(num(l.w ?? D.w, 25, 120, 'Ширина наклейки, мм')), h: Math.round(num(l.h ?? D.h, 15, 120, 'Высота наклейки, мм')),
      shelf: Math.round(num(l.shelf ?? D.shelf, 6, 240, 'Срок годности, часов')),
      store: typeof l.store === 'string' && l.store.trim() ? l.store.trim().slice(0, 40) : D.store, qr: l.qr === undefined ? cfg().label.qr !== false : !!l.qr, roll: labelRoll(l) }; })(),
    cabinet: (() => {
      const x = body.cabinet && typeof body.cabinet === 'object' ? body.cabinet : cfg().cabinet;
      return { on: x.on !== false, cash: !!x.cash, signup: x.signup !== false, cutoff: Math.round(num(x.cutoff ?? DEF_CFG.cabinet.cutoff, 8, 20, 'Заказ на завтра в кабинете — до какого часа')) };
    })(),
    social: socialCfg(body.social),
    legal: legalCfg(body.legal),
    kitchen: (body.kitchen && typeof body.kitchen === 'object' && geo.read(body.kitchen, false)) || cfg().kitchen,
    ingPrices: Object.fromEntries(Object.entries(body.ingPrices || {}).filter(([k]) => Object.prototype.hasOwnProperty.call(MENU.prices, k)).map(([k, v]) => [k, Math.round(num(v, 0, 10000000, 'Цена продукта'))])),
  };
  if (!out.workdays.length) throw err.validation('Отметьте хотя бы один рабочий день');
  // каждый день питания — ровно в одной доставке, вечером за 1–3 дня до него
  const WDN = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const cover = new Map();
  for (const r of out.delivery) {
    for (const w of r.days) {
      if (!out.workdays.includes(w)) continue;
      if (cover.has(w)) throw err.validation(`День питания ${WDN[w]} стоит сразу в двух доставках`);
      const gap = (w - r.eve + 7) % 7;
      if (gap < 1 || gap > 3) throw err.validation(`Питание на ${WDN[w]} можно привезти только за 1–3 дня — накануне вечером или раньше`);
      cover.set(w, r.eve);
    }
  }
  const missing = out.workdays.filter((w) => !cover.has(w));
  if (missing.length) throw err.validation(`Выберите вечер доставки для дней питания: ${missing.map((w) => WDN[w]).join(', ')}`);
  const byEve = new Map();
  for (const w of out.workdays) { const e = cover.get(w); if (!byEve.has(e)) byEve.set(e, []); byEve.get(e).push(w); }
  out.delivery = [...byEve].map(([eve, days]) => ({ eve, days: days.sort() }));
  out.dlvPast = dlvPastFor(cur0, out);
  return db.tx(() => {
    db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", JSON.stringify(out), now());
    bump(); auth.audit(me.id, 'settings', 'settings', 'cfg', 'ok');
    return { ok: true };
  });
}

// ---------- команда ----------
const pubStaff = (s) => ({ id: s.id, name: s.name, phone: s.phone, role: s.role, is_active: !!s.is_active, must_change_password: !!s.must_change_password, created_at: s.created_at, lang: s.lang || '' });
/** Язык программы у сотрудника: запоминается, чтобы на другом телефоне программа открылась на нём же. */
function setStaffLang(me, body) {
  const lang = V.oneOf(body, 'lang', i18n.LANGS, { label: 'Язык' });
  db.run('UPDATE staff SET lang = ?, updated_at = ? WHERE id = ?', lang === 'ru' ? '' : lang, now(), me.id);
  return { ok: true, lang };
}
function listStaff(me) { owner(me); return db.all('SELECT * FROM staff ORDER BY role, name').map(pubStaff); }
async function createStaff(me, body) {
  owner(me);
  const name = str(body, 'name', 'Имя', 120, 1);
  const phone = auth.validatePhone(body);
  const role = V.oneOf(body, 'role', ['cook', 'courier'], { label: 'Роль' });
  const pw = auth.validatePassword(body.password);
  const hash = await auth.hashPassword(pw);
  return db.tx(() => {
    if (db.get('SELECT id FROM staff WHERE phone_norm = ?', phone.norm)) throw err.conflict('phone_taken', 'Сотрудник с таким телефоном уже есть');
    const id = uuid(); const t = now();
    db.run('INSERT INTO staff(id, name, phone, phone_norm, role, is_active, password_hash, must_change_password, created_at, updated_at) VALUES (?,?,?,?,?,1,?,1,?,?)', id, name, phone.raw, phone.norm, role, hash, t, t);
    auth.audit(me.id, 'staff_create', 'staff', id, 'ok', { role });
    return { id };
  });
}
function updateStaff(me, id, body) {
  owner(me);
  const s = db.get('SELECT * FROM staff WHERE id = ?', id);
  if (!s) throw err.notFound('Сотрудник не найден');
  const name = str(body, 'name', 'Имя', 120, 1);
  const phone = auth.validatePhone(body);
  const role = s.role === 'owner' ? 'owner' : V.oneOf(body, 'role', ['cook', 'courier'], { label: 'Роль' });
  const active = s.id === me.id ? true : V.bool(body, 'is_active', !!s.is_active);
  return db.tx(() => {
    const dup = db.get('SELECT id FROM staff WHERE phone_norm = ? AND id <> ?', phone.norm, id);
    if (dup) throw err.conflict('phone_taken', 'Сотрудник с таким телефоном уже есть');
    db.run('UPDATE staff SET name=?, phone=?, phone_norm=?, role=?, is_active=?, updated_at=?, version = version + 1 WHERE id=?', name, phone.raw, phone.norm, role, b(active), now(), id);
    if (!active || role !== s.role || phone.norm !== s.phone_norm) { if (id !== me.id) auth.revokeAllSessions(id); }
    auth.audit(me.id, 'staff_update', 'staff', id, 'ok', { role, active });
    return { ok: true };
  });
}
async function resetPassword(me, id, body) {
  owner(me);
  const s = db.get('SELECT * FROM staff WHERE id = ?', id);
  if (!s || s.id === me.id) throw err.notFound('Сотрудник не найден');
  const hash = await auth.hashPassword(auth.validatePassword(body.password));
  return db.tx(() => {
    db.run('UPDATE staff SET password_hash = ?, must_change_password = 1, updated_at = ?, version = version + 1 WHERE id = ?', hash, now(), id);
    auth.revokeAllSessions(id);
    auth.audit(me.id, 'staff_reset_password', 'staff', id, 'ok');
    return { ok: true };
  });
}

// ---------- пример данных ----------
/** Пробные 2 дня: цена рациона ×2 со скидкой trialPct, округлённо до тысячи. */
const trialPrice = (c, plan) => Math.round(c.prices[plan] * 2 * (1 - c.trialPct / 100) / 1000) * 1000;
function loadDemo(me) {
  owner(me);
  const T = time.today(); const d = (n) => time.addDays(T, n); const t = now(); const c = cfg();
  const price = (plan, days, trial) => (trial ? trialPrice(c, plan) : Math.round(c.prices[plan] * days * (1 - (c.disc[days] || 0) / 100) / 100) * 100);
  return db.tx(() => {
    if (db.get('SELECT count(*) AS n FROM clients WHERE demo = 1').n) throw err.conflict('demo_exists', 'Пример уже загружен');
    const cl = [
      ['Нигора Каримова', '+998 90 111 22 33', 'Давлатобод', '5-й квартал, дом 14, кв. 8', 'Возле магазина «Гулистон»', 'Ocean', '', '', 'bal', 12, -6, 'now', [41.0207, 71.6052]],
      ['Азиз Турсунов', '+998 91 222 33 44', 'Центр', 'ул. Навои, 27', 'Вход со двора', 'Тренер (промокод)', 'RUSTAM', '', 'sport', 24, -12, 'now', [41.0003, 71.6684]],
      ['Малика Юсупова', '+998 93 333 44 55', 'Чорсу', 'ул. Уйчи, 40, кв. 3', 'Третий подъезд', 'Instagram', '', 'рыба', 'lite', 6, -4, 'now', [40.9951, 71.6593]],
      ['Шахзод Рахимов', '+998 94 444 55 66', 'Давлатобод', '2-й квартал, дом 3', '', 'Ocean', '', '', 'bal', -2, 1, 'later', [41.0232, 71.6086]],
      ['Дилноза Ахмедова', '+998 97 555 66 77', 'Центр', 'ул. Бобура, 12', 'Напротив школы №5', 'Сарафанное радио', '', 'орехи', 'bal', 12, 1, 'courier', null, ['Перекус|Йогурт-парфе с гранолой и гранатом']],
      ['Бобур Исмоилов', '+998 99 666 77 88', 'Центр', 'ул. Навои, 61', 'Офис на 3-м этаже', 'Тренер (промокод)', 'RUSTAM', '', 'max', 24, -3, 'now', [41.0012, 71.6655]],
      ['Феруза Каримова', '+998 90 888 99 00', 'Чорсу', 'ул. Уйчи, 18', '', 'Instagram', '', '', 'lite', 12, -1, 'now', [40.9968, 71.6611]],
    ];
    for (const [name, phone, district, addr, mark, src, promo, excl, plan, days0, off, pay, ll, swaps] of cl) {
      const id = uuid();
      const nf2 = nameFields({ name });
      db.run('INSERT INTO clients(id, name, first_name, last_name, phone, district, addr, mark, lat, lng, src, promo, excl, swaps, note, demo, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)', id, name, nf2.first_name, nf2.last_name, phone, district, addr, mark, ll ? ll[0] : null, ll ? ll[1] : null, src, promo, excl, JSON.stringify(swaps || []), '', t, t);
      const sid = uuid(); const trial = days0 < 0; const days = trial ? 2 : days0; const pr = price(plan, days, trial);
      db.run('INSERT INTO subs(id, client_id, plan, days, start, trial, price, paid, pay_method, collect, note, goal, demo, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)',
        sid, id, plan, days, d(off), b(trial), pr, b(pay === 'now'), pay === 'now' ? 'Click' : 'наличные', pay === 'courier' ? pr : 0, '', GOAL_PLAN[plan], t, t);
      if (pay === 'now') db.run("INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, demo, created_at) VALUES (?,?,?,'Click','sub',?,?,?,1,?)", uuid(), off < 0 ? d(off) : T, pr, sid, name, me.id, t);
    }
    db.run("INSERT INTO expenses(id, date, cat, amount, note, staff_id, demo, created_at) VALUES (?,?,'Продукты',2850000,'Чорсу и курица у оптовика',?,1,?)", uuid(), d(-3), me.id, t);
    db.run("INSERT INTO expenses(id, date, cat, amount, note, staff_id, demo, created_at) VALUES (?,?,'Упаковка',900000,'1 000 контейнеров',?,1,?)", uuid(), d(-3), me.id, t);
    bump(); auth.audit(me.id, 'demo_load', 'system', null, 'ok');
    return { ok: true };
  });
}
function clearDemo(me) {
  owner(me);
  return db.tx(() => {
    const subs = db.all('SELECT id FROM subs WHERE demo = 1').map((r) => r.id);
    const orders = db.all('SELECT id FROM orders WHERE demo = 1').map((r) => r.id);
    for (const id of subs) { db.run('DELETE FROM sub_pauses WHERE sub_id = ?', id); db.run("DELETE FROM deliveries WHERE kind = 'ev' AND ref_id = ?", id); db.run("DELETE FROM payments WHERE kind = 'sub' AND ref_id = ?", id); }
    for (const id of orders) { db.run("DELETE FROM deliveries WHERE kind = 'am' AND ref_id = ?", id); db.run("DELETE FROM payments WHERE kind = 'order' AND ref_id = ?", id); }
    db.run('DELETE FROM subs WHERE demo = 1');
    db.run('DELETE FROM orders WHERE demo = 1');
    db.run('DELETE FROM client_notes WHERE client_id IN (SELECT id FROM clients WHERE demo = 1)');
    db.run('DELETE FROM reminders WHERE client_id IN (SELECT id FROM clients WHERE demo = 1)');
    db.run('DELETE FROM clients WHERE demo = 1');
    db.run('DELETE FROM payments WHERE demo = 1');
    db.run('DELETE FROM expenses WHERE demo = 1');
    db.run('DELETE FROM pool_days WHERE demo = 1');
    bump(); auth.audit(me.id, 'demo_clear', 'system', null, 'ok');
    return { ok: true };
  });
}

// ---------- очистка после проверок (2.2.0) ----------
// Удаляет всё, что набрали для проверок: клиентов и всё, что к ним привязано, заказы, оплаты, доставки, витрину, отметки кухни,
// кабинеты и трекер клиентов, SMS-журнал. Остаются расходы, сотрудники (и их входы), настройки, меню, журнал действий.
// Перед удалением — копия базы (pp-prewipe-…db в «Резервных копиях»). Подтверждение — число клиентов, которое видел владелец.
const WIPE = [ // порядок: сначала зависимые таблицы
  ['pay_tx', 'pay'], ['workout_sets', 'fit'], ['workouts', 'fit'], ['food_logs', 'fit'], ['fit_ritmo', 'fit'], ['fit_rem_marks', 'fit'], ['fit_rems', 'fit'],
  ['fit_pings', 'fit'], ['body_logs', 'fit'], ['weights', 'fit'], ['notices', 'cab'], ['balance_ops', 'pay'], ['client_notes', 'notes'], ['reminders', 'notes'],
  ['sub_pauses', 'subs'], ['checkouts', 'pay'], ['subs', 'subs'], ['clients', 'clients'], ['orders', 'orders'], ['deliveries', 'dlv'], ['payments', 'pay'],
  ['kitchen_marks', 'marks'], ['pool_days', 'pool'], ['sms_log', 'sms'], ['push_subs', 'cab'], ['client_codes', 'cab'], ['client_sessions', 'cab'], ['consents', 'cab'],
];
const hasTable = (t) => !!db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", t);
function wipeCounts() {
  const g = {};
  for (const [t, k] of WIPE) if (hasTable(t)) g[k] = (g[k] || 0) + db.get(`SELECT count(*) AS n FROM ${t}`).n;
  const ex = db.get('SELECT count(*) AS n, coalesce(sum(amount), 0) AS s FROM expenses WHERE cancelled_at IS NULL');
  return { del: g, keep: { expenses: ex.n, expSum: ex.s, staff: db.get('SELECT count(*) AS n FROM staff').n } };
}
function wipePreview(me) { owner(me); return wipeCounts(); }
function wipeTest(me, body, backupFn) {
  owner(me);
  const before = wipeCounts();
  if (String(body && body.confirm) !== String(before.del.clients || 0)) throw err.validation('Введите число клиентов, которые удалятся — так мы понимаем, что вы видели список');
  const backup = backupFn ? backupFn('prewipe') : null; // без копии не чистим: ошибка копирования остановит очистку
  db.tx(() => { for (const [t] of WIPE) if (hasTable(t)) db.run(`DELETE FROM ${t}`); });
  bump();
  auth.audit(me.id, 'wipe_test_data', 'system', null, 'ok', { deleted: before.del, backup: backup && backup.name });
  return { ok: true, deleted: before.del, kept: wipeCounts().keep, backup: backup ? backup.name : null };
}

// ---------- выгрузки ----------
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // защита от формул в Excel
  return '"' + s.replace(/"/g, '""') + '"';
}
function moneyCsv(me, q) {
  owner(me);
  const month = typeof q.month === 'string' && /^\d{4}-\d{2}$/.test(q.month) ? q.month : time.today().slice(0, 7);
  const c = cfg();
  const rows = [['Тип', 'Дата', 'Статья или плательщик', 'Способ', 'Сумма, сум']];
  for (const p of db.all("SELECT * FROM payments WHERE cancelled_at IS NULL AND substr(date, 1, 7) = ? ORDER BY date", month)) rows.push(['Поступление', p.date, p.who || p.kind, p.method, p.amount]);
  for (const p of db.all('SELECT date, sum(sold) AS n, item FROM pool_days WHERE substr(date, 1, 7) = ? GROUP BY date, item ORDER BY date', month)) {
    if (p.n) rows.push(['Витрина Ocean', p.date, p.item, '', p.n * (c.prices[p.item] || 0)]);
  }
  for (const e of db.all('SELECT * FROM expenses WHERE cancelled_at IS NULL AND substr(date, 1, 7) = ? ORDER BY date', month)) rows.push(['Расход', e.date, e.cat + (e.note ? ': ' + e.note : ''), '', -e.amount]);
  return { filename: `dengi-${month}.csv`, body: '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') };
}
function exportJson(me) {
  owner(me);
  const tables = ['clients', 'client_notes', 'reminders', 'subs', 'sub_pauses', 'orders', 'payments', 'expenses', 'deliveries', 'kitchen_marks', 'pool_days', 'settings'];
  return { exported_at: now(), app: 'pp-kitchen', data: Object.fromEntries(tables.map((t) => [t, db.all(`SELECT * FROM ${t}`)])) };
}

module.exports = {
  POPULAR,
  state, rev, cfg, createClient, updateClient, deleteClient, addNote, saveBody, createSub, updateSub, pauseSub, stopSub, paySub, deleteSub,
  createPayment, cancelPayment, createExpense, cancelExpense, setDelivery, setPoint, acceptCash, setMark,
  saveSwaps, checkin, remind, unremind, saveSettings, listStaff, createStaff, updateStaff, resetPassword, pubStaff, setStaffLang, loadDemo, clearDemo, wipePreview, wipeTest, moneyCsv, exportJson, owner,
  TARGET, targetOf, fillBags, bagOf, MEALS_N, dailyOnce, dailyRules, dlvPastFor, rulesOf, smsTick, smsDue, smsState, smsTest, smsFill, smsFit, smsWorst, PLAN_N, SMS_MAX,
  METHODS, ECAT, PLANS, SALE, RETIRED, GOAL_PLAN, ACTS, GOALS, kcalNorm, bodyNorm, actFrom, pickAt, menu, swapsOf, SMS_TX, smsTpl, smsText, smsCheckLang, toLat, bump, eatDaysOf, eveOfSub, schedEveOf, firstEveOf, dmy, daysTxt, smsSend, smsPhone, syncWeight, logWeight, fillWeights,
};

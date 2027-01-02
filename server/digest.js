'use strict';
// Итоги дня для владельца (2.7.0): деньги, доставка, клиенты и завтра — по тем же правилам, что экран «Сегодня»
// в программе (public/app.js: monthMoney, dlvCard, renewList, debtList, rationsOn, kitchenFor).
// Текст уходит в Telegram (server/tg.js). Имён клиентов в нём нет — только числа и суммы: так данные клиентов
// не попадают в Telegram, а подробности владелец открывает по ссылке в программе.
const db = require('./db');
const time = require('./time');
const dom = require('./domain');
const i18n = require('./i18n');

const PLANS = ['mini', 'lite', 'bal', 'bal2', 'sport', 'max', 'mass', 'ou', 'brk'];
// приёмы пищи в рационе — как PL[…].skip и .only в public/app.js
const SKIP = { mini: ['Полдник'], lite: ['Полдник'] };
const ONLY = { ou: ['Обед', 'Ужин'], brk: ['Завтрак', 'Перекус'] };
const inPlan = (p, meal) => (ONLY[p] ? ONLY[p].includes(meal) : !(SKIP[p] || []).includes(meal));
const WD_RU = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MON_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const wdOf = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const fdate = (d) => `${+d.slice(8, 10)} ${MON_RU[+d.slice(5, 7) - 1]}`;
const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
const nf = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
function memo(f) { const m = new Map(); return (k, key = k) => { if (!m.has(key)) m.set(key, f(k)); return m.get(key); }; }
function group(rows, key) {
  const m = new Map();
  for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + r.amount);
  return [...m].sort((a, b) => b[1] - a[1]);
}

/** Цифры дня T: что было сегодня и что ждёт завтра. */
function build(T = time.today(), c = dom.cfg()) {
  const work = (d) => c.workdays.includes(wdOf(d));
  const clients = new Map(db.all('SELECT id, excl, swaps, created_at FROM clients WHERE deleted_at IS NULL').map((x) => [x.id, x]));
  const subs = db.all('SELECT * FROM subs WHERE deleted_at IS NULL').filter((s) => clients.has(s.client_id));
  const daysOf = memo((s) => dom.eatDaysOf(s, c));
  const days = (s) => daysOf(s, s.id);
  const sched = memo((d) => dom.schedEveOf(d, c));
  // вечер доставки дня питания — как eveOfSub на сервере и evOf в программе
  const evOf = (s, d) => { const E = sched(d); return s.first_eve && d > s.first_eve && (!E || E < s.first_eve) ? s.first_eve : E; };
  const bag = (s, E) => days(s).filter((d) => evOf(s, d) === E);
  function st(s) {
    const ds = days(s); if (!ds.length) return { k: 'none', left: 0 };
    const first = ds[0], last = ds[ds.length - 1], left = ds.filter((d) => d >= T).length;
    if ((s.stop_at && s.stop_at <= T) || last < T) return { k: 'end', left: 0, first, last };
    return { k: first > T ? 'soon' : 'on', left, first, last };
  }

  // ---- деньги ----
  const pays = db.all('SELECT amount, method FROM payments WHERE date = ? AND cancelled_at IS NULL', T);
  const exps = db.all('SELECT amount, cat FROM expenses WHERE date = ? AND cancelled_at IS NULL', T);
  const cash = db.get("SELECT coalesce(sum(cash), 0) AS n, count(*) AS k FROM deliveries WHERE kind = 'ev' AND cash > 0 AND cash_accepted = 0 AND date <= ?", T);
  const M = T.slice(0, 7);
  const month = db.get('SELECT coalesce(sum(amount), 0) AS n FROM payments WHERE substr(date, 1, 7) = ? AND cancelled_at IS NULL', M).n;
  const tg = dom.targetOf(M, c.variant);
  const money = { pay: sum(pays, (p) => p.amount), byMethod: group(pays, 'method'), exp: sum(exps, (e) => e.amount), byCat: group(exps, 'cat'),
    cash: cash.n, cashN: cash.k, month, plan: tg ? tg.rev : 0 };

  // ---- доставка сегодня вечером ----
  const marks = new Map(db.all("SELECT ref_id, status FROM deliveries WHERE kind = 'ev' AND date = ?", T).map((r) => [r.ref_id, r.status]));
  const tonight = subs.filter((s) => bag(s, T).length);
  const dlv = { n: tonight.length, ok: tonight.filter((s) => marks.get(s.id) === 'ok').length, fail: tonight.filter((s) => marks.get(s.id) === 'fail').length };
  dlv.none = dlv.n - dlv.ok - dlv.fail;

  // ---- клиенты ----
  const bd = (iso) => (iso ? time.businessDate(iso) : '');
  const byClient = new Map();
  for (const s of subs) { if (!byClient.has(s.client_id)) byClient.set(s.client_id, []); byClient.get(s.client_id).push(s); }
  for (const a of byClient.values()) a.sort((x, y) => y.start.localeCompare(x.start));
  const made = { new: 0, afterTrial: 0, renew: 0, trial: 0, change: 0 };
  for (const s of subs.filter((x) => bd(x.created_at) === T)) {
    const before = byClient.get(s.client_id).filter((o) => o.id !== s.id && o.created_at < s.created_at);
    if (s.prev_id) made.change++;
    else if (s.trial) made.trial++;
    else if (before.some((o) => !o.trial)) made.renew++;
    else if (before.length) made.afterTrial++;
    else made.new++;
  }
  // «Продлить подписку» — как renewList: заканчивается (пробные — последний день) или закончилась за 14 дней,
  // клиент не продлил и не отмечен «не продлевает»
  const skip = new Set(db.all("SELECT ref_id FROM reminders WHERE kind = 'skip'").map((r) => r.ref_id));
  let renew = 0;
  for (const a of byClient.values()) {
    const s = a[0], x = st(s);
    const due = (x.k === 'on' && x.left <= (s.trial ? 1 : 3)) || (x.k === 'end' && x.last && x.last >= time.addDays(T, -14));
    if (due && !skip.has(s.id)) renew++;
  }
  // «Ждут оплату» — как debtList: не оплачено, питание не закончилось больше 30 дней назад; «курьер возьмёт» — отдельно
  const owe = subs.filter((s) => !s.paid && s.price > 0).filter((s) => { const x = st(s); return x.k !== 'end' || (x.last || '') >= time.addDays(T, -30); });
  const debt = owe.filter((s) => !(s.collect > 0)), courier = owe.filter((s) => s.collect > 0);
  const cl = { fresh: [...clients.values()].filter((x) => bd(x.created_at) === T).length, made, renew, debtN: debt.length, debt: sum(debt, (s) => s.price), courier: sum(courier, (s) => s.price) };

  // ---- завтра ----
  let D = time.addDays(T, 1); for (let i = 0; i < 7 && !work(D); i++) D = time.addDays(D, 1);
  const eat = subs.filter((s) => days(s).includes(D));
  const byPlan = PLANS.map((p) => [dom.PLAN_N[p], eat.filter((s) => s.plan === p).length]).filter(([, n]) => n);
  const E = time.addDays(T, 1), ev = subs.map((s) => [s, bag(s, E)]).filter(([, ds]) => ds.length);
  const evDates = [...new Set(ev.flatMap(([, ds]) => ds))].sort();
  // исключения и замены на кухне завтра — как блок «Исключения и замены» (kitchenFor): по каждому дню питания
  const M2 = dom.menu(), menuIdx = (d) => {
    let n = 0;
    if (d >= c.menuStart) { for (let x = c.menuStart; x < d; x = time.addDays(x, 1)) if (work(x)) n++; } else { for (let x = d; x < c.menuStart; x = time.addDays(x, 1)) if (work(x)) n--; }
    if (!work(d)) n += 7;
    return ((n % 14) + 14) % 14;
  };
  let excl = 0;
  for (const d of evDates) {
    const keys = new Set(M2.days[menuIdx(d)].map(([m, dish]) => m + '|' + dish));
    for (const [s, ds] of ev) {
      if (!ds.includes(d)) continue;
      const cli = clients.get(s.client_id), meal = (k) => k.split('|')[0];
      const zam = dom.swapsOf(cli).filter((k) => keys.has(k) && inPlan(s.plan, meal(k)) && (M2.backup || []).some((b) => b[0] === meal(k)));
      if ((cli.excl || '').trim() || zam.length) excl++;
    }
  }
  const tmr = { D, eat: eat.length, byPlan, E, addr: ev.length, dates: evDates, excl };
  return { T, money, dlv, cl, tmr };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Числа в списках «Payme 800 000»: по-английски — 800,000, как делает переводчик. */
const nl = (n, lang) => (lang === 'en' ? String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : nf(n));
const dates = (ds) => (ds.length === 1 ? fdate(ds[0]) : ds.slice(0, -1).map((d) => +d.slice(8, 10)).join(', ') + ' и ' + fdate(ds[ds.length - 1]));

/** Сообщение для Telegram (HTML) на языке lang: ru, uz, uzc, en. */
function text(x, lang = 'ru', host = process.env.PP_CANONICAL_HOST || 'ritmo-app.uz') {
  const t = (s) => esc(i18n.tr(s, lang));
  const cap = (v) => v.charAt(0).toUpperCase() + v.slice(1);
  const list = (pairs) => cap(pairs.map(([k, n]) => `${esc(i18n.tr(k, lang))} ${nl(n, lang)}`).join(' · '));
  const { money: m, dlv, cl, tmr } = x, L = [];
  L.push(`<b>${t('Ritmo · итоги дня')}</b>`, t(`${WD_RU[wdOf(x.T)]}, ${fdate(x.T)}`), '');

  L.push(`<b>${t('Деньги')}</b>`);
  if (m.pay) L.push(t(`Оплаты за день: ${nf(m.pay)} сум`), list(m.byMethod)); else L.push(t('Оплат сегодня не было'));
  if (m.exp) L.push(t(`Расходы за день: ${nf(m.exp)} сум`), list(m.byCat)); else L.push(t('Расходов сегодня не было'));
  if (m.cash) L.push(t(`Наличные у курьера — принять в кассу: ${nf(m.cash)} сум`));
  L.push(t(m.plan ? `Выручка за месяц: ${nf(m.month)} сум · ${Math.round(m.month / m.plan * 100)}% плана` : `Выручка за месяц: ${nf(m.month)} сум`), '');

  L.push(`<b>${t('Доставка')}</b>`);
  if (!dlv.n) L.push(t('Сегодня вечером доставки не было'));
  else {
    L.push(t(`Доставлено: ${dlv.ok} из ${dlv.n}`));
    if (dlv.fail) L.push(t(`Не дома: ${dlv.fail}`));
    if (dlv.none) L.push(t(`Не отмечено: ${dlv.none}`));
  }
  L.push('');

  L.push(`<b>${t('Клиенты')}</b>`, t(`Новые клиенты: ${cl.fresh}`));
  const mk = cl.made, total = mk.new + mk.afterTrial + mk.renew + mk.trial + mk.change;
  L.push(t(`Оформлено подписок: ${total}`));
  const parts = [['новые', mk.new], ['после пробных', mk.afterTrial], ['продления', mk.renew], ['пробные', mk.trial], ['смена рациона', mk.change]].filter(([, n]) => n);
  if (parts.length) L.push(cap(parts.map(([k, n]) => t(`${k}: ${n}`)).join(' · ')));
  L.push(t(`Продлить подписку: ${cl.renew}`));
  L.push(cl.debtN ? t(`Ждут оплату: ${cl.debtN} на ${nf(cl.debt)} сум`) : t('Долгов нет'));
  if (cl.courier) L.push(t(`Курьер привезёт наличными ещё: ${nf(cl.courier)} сум`));
  L.push('');

  L.push(`<b>${t('Завтра')}</b>`);
  L.push(tmr.eat ? t(`Рационы на ${fdate(tmr.D)}: ${tmr.eat}`) : t(`Рационов на ${fdate(tmr.D)} нет`));
  if (tmr.byPlan.length) L.push(tmr.byPlan.map(([p, n]) => `${esc(p)} ${nl(n, lang)}`).join(' · '));
  if (tmr.addr) {
    L.push(`${t(`Адресов завтра вечером: ${tmr.addr}`)} · ${t(`питание на ${dates(tmr.dates)}`)}`);
    L.push(t(`Исключения и замены: ${tmr.excl}`));
  } else L.push(t('Завтра вечером доставки нет'));
  L.push('', `<a href="https://${esc(host)}/staff">${t('Открыть программу')}</a>`);
  return L.join('\n');
}

module.exports = { build, text };

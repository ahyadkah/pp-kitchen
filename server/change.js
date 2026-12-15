'use strict';
// Смена рациона по ходу подписки — клиент сам в кабинете.
// С какого дня: первая доставка, которую кухня ещё не начала готовить (вечер позже сегодняшнего или сегодня до часа отсечки);
// сумку не делим — новый рацион начинается с первого дня этой доставки.
// Деньги: стоимость оставшихся дней пересчитывается в той же пропорции, что и цены рационов на этот срок
// (скидка подписки сохраняется). Подписка оплачена: дороже — доплата онлайн или курьеру, дешевле — разница на баланс.
// Не оплачена: просто пересчитывается сумма к оплате.
const db = require('./db');
const time = require('./time');
const { err, uuid, V } = require('./util');
const dom = require('./domain');
const notices = require('./notices');
const auth = require('./auth');
const pay = require('./pay');

const cab = () => require('./cabinet');
const nowIso = () => time.nowIso();
const r1000 = (n) => Math.round(n / 1000) * 1000; // суммы смены — до тысячи, как в прайсе
const hourTash = () => new Date(time.nowMs() + time.OFFSET_MS).getUTCHours();
const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/** Как оплачена подписка: paid — вся стоимость оплачена, courier/debt — не оплачена (курьеру или долг),
    partial — ждём доплату за прошлую смену (тогда менять ещё раз нельзя), free — бесплатная. */
function payOf(s) {
  const V = (s.price || 0) + (s.carry || 0);
  if (s.collect > 0) return s.paid || s.carry ? 'partial' : 'courier';
  if (s.paid) return 'paid';
  if (s.price > 0) return s.carry ? 'partial' : 'debt';
  return V > 0 ? 'paid' : 'free';
}

/** С какого дня можно сменить рацион: { D — первый день, E — вечер доставки, k — дней до него, r — дней с него } или null. */
function changeable(s, c) {
  if (s.stop_at || s.trial || s.deleted_at || s.demo) return null;
  const T = time.today(), before = hourTash() < cab().cab(c).cutoff;
  const ds = dom.eatDaysOf(s, c);
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i]; if (d <= T) continue;
    const E = dom.eveOfSub(s, d, c);
    if (!E || E < T || (E === T && !before)) continue;
    if (i > 0 && dom.eveOfSub(s, ds[i - 1], c) === E) continue; // середину одной доставки не делим
    return { D: d, E, k: i, r: ds.length - i };
  }
  return null;
}
/** Деньги при смене на рацион plan. */
function quote(s, plan, c, ch = changeable(s, c)) {
  if (!ch) return null;
  const N = s.days, V = (s.price || 0) + (s.carry || 0); // стоимость подписки
  const la = cab().priceOf(c, s.plan, N, !!s.trial), lb = cab().priceOf(c, plan, N, !!s.trial);
  const oldRem = ch.k === 0 ? V : r1000(V * ch.r / N);
  const k = la > 0 ? lb / la : 1;
  const newRem = V > 0 ? r1000(oldRem * k) : 0;
  return { ...ch, V, oldRem, newRem, diff: newRem - oldRem, total: V > 0 ? r1000(V * k) : 0, pay: payOf(s) };
}
/** Какую подписку меняем: последнюю в цепочке смен (вдруг рацион уже меняли). */
function target(cl, subId) {
  let s = db.get('SELECT * FROM subs WHERE id = ? AND client_id = ? AND deleted_at IS NULL', String(subId || ''), cl.id);
  if (!s) throw err.notFound('Подписка не найдена');
  for (let i = 0; i < 10 && s.next_id; i++) { const n = db.get('SELECT * FROM subs WHERE id = ? AND deleted_at IS NULL', s.next_id); if (!n) break; s = n; }
  return s;
}
/** Варианты для окна «Сменить рацион». */
function options(ctx) {
  const c = dom.cfg(), cl = cab().profile(ctx.my, ctx.query.cid), s = target(cl, ctx.query.sub_id);
  const ch = changeable(s, c);
  if (!ch) return { ok: false, reason: s.trial ? 'trial' : s.stop_at ? 'stopped' : 'late' };
  const list = dom.PLANS.filter((k) => +c.prices[k] > 0 && k !== s.plan).map((k) => {
    const q = quote(s, k, c, ch);
    return { k, name: dom.PLAN_N[k], kcal: c.kcal[k] || null, meals: dom.MEALS_N[k] || 5, diff: q.diff, newRem: q.newRem, total: q.total };
  });
  if (payOf(s) === 'partial') return { ok: false, reason: 'partial' };
  return { ok: true, sub_id: s.id, plan: s.plan, name: dom.PLAN_N[s.plan], from: ch.D, eve: ch.E, left: ch.r, done: ch.k, pay: payOf(s),
    oldRem: quote(s, s.plan, c, ch).oldRem, price: s.price, collect: s.collect, list, providers: [...pay.available(c).filter((p) => p.online), { id: 'cash', name: 'курьеру', online: false }], credit: cl.credit || 0 };
}
/** Сменить рацион. Доплата онлайн — сначала заказ на оплату, смена — когда платёжная система подтвердит. */
function request(ctx) {
  const c = dom.cfg();
  if (!cab().cab(c).on) throw err.forbidden('Кабинет клиента пока закрыт');
  const cl = cab().profile(ctx.my, ctx.body.cid), s = target(cl, ctx.body.sub_id), b = ctx.body;
  const plan = V.oneOf(b, 'plan', dom.PLANS, { label: 'Рацион' });
  if (plan === s.plan) throw err.validation('Это ваш рацион сейчас — выберите другой');
  if (!(+c.prices[plan] > 0)) throw err.validation('Этот рацион сейчас не продаётся');
  const q = quote(s, plan, c);
  if (!q) throw err.validation(s.trial ? 'Пробные дни поменять нельзя' : 'Рацион уже не успеваем поменять — ближайшие дни готовятся. Напишите нам.');
  if (q.pay === 'partial') throw err.validation('Сначала дождёмся доплаты за прошлую смену рациона — потом можно сменить ещё раз. Или напишите нам.');
  if (q.pay === 'paid' && q.diff > 0) {
    const provider = V.oneOf(b, 'provider', Object.keys(pay.PROVIDERS), { label: 'Способ доплаты' });
    const P = pay.PROVIDERS[provider];
    if (provider !== 'cash' && !P.ready(c)) throw err.validation('Этот способ оплаты пока недоступен'); // доплату курьеру принимаем всегда — он и так едет
    if (P.online) {
      const co = db.tx(() => {
        db.run(`UPDATE checkouts SET status = 'cancelled' WHERE client_id = ? AND status = 'new'
          AND NOT EXISTS (SELECT 1 FROM pay_tx t WHERE t.checkout_id = checkouts.id AND t.state = 1)`, cl.id);
        const id = uuid(), no = 1000 + db.nextCounter('checkout');
        db.run('INSERT INTO checkouts(id, no, client_id, phone, plan, days, trial, start, amount, provider, kind, from_sub, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
          id, no, cl.id, ctx.my.phone, plan, q.r, 0, q.D, q.diff, provider, 'change', s.id, nowIso());
        return db.get('SELECT * FROM checkouts WHERE id = ?', id);
      });
      return { no: co.no, url: P.url(co, `${(ctx.origin || 'https://ritmo-app.uz')}/my/paid/${co.no}`) };
    }
    return { done: true, ...db.tx(() => apply(s, plan, c, { courier: true })) };
  }
  return { done: true, ...db.tx(() => apply(s, plan, c, {})) };
}
/**
 * Применить смену (внутри транзакции). how: { courier } — доплата курьеру, { online: {amount, method, no} } — оплачено онлайн.
 * Возвращает { sub_id, from, plan, diff, credit }.
 */
function apply(s0, plan, c, how) {
  const s = db.get('SELECT * FROM subs WHERE id = ?', s0.id), q = quote(s, plan, c);
  if (!q) throw err.conflict('late', 'Рацион уже не успеваем поменять — ближайшие дни готовятся');
  const cl = db.get('SELECT * FROM clients WHERE id = ?', s.client_id), t = nowIso(), was = dom.PLAN_N[s.plan], now = dom.PLAN_N[plan];
  if (q.pay === 'partial') throw err.conflict('partial', 'Сначала дождёмся доплаты за прошлую смену рациона');
  const paid = q.pay === 'paid', courier = q.pay === 'courier';
  // онлайн доплатили, а за это время ближайшая доставка ушла в работу — берём столько, сколько заплатили
  const extra = how.online ? how.online.amount : paid && q.diff > 0 ? q.diff : 0;
  const credit = paid && q.diff < 0 ? -q.diff : 0;
  const line = `Смена рациона в кабинете: «${was}» → «${now}» с ${dom.dmy(q.D)}, ${q.r} дн.`;
  const money = paid ? (extra ? `Доплата ${fmt(extra)} сум${how.online ? ` — оплачено (${how.online.method}, заказ №${how.online.no})` : ' — курьеру при доставке'}.`
    : credit ? `Разница ${fmt(credit)} сум — на баланс клиента.` : 'Без доплаты.')
    : q.total || q.newRem ? `Сумма к оплате пересчитана.` : '';
  let sid = s.id;
  const tail = (x) => (x ? 'trim(note || char(10) || ?)' : 'trim(note || ?)'); // заметка: прежняя и строка о смене
  if (q.k === 0) {
    // подписка ещё не началась — меняем рацион в ней самой
    let price = s.price, collect = s.collect, carry = s.carry || 0;
    if (!paid) { price = Math.max(0, q.total - carry); collect = courier ? price : 0; }
    else if (extra) { price = s.price + extra; collect = how.online ? s.collect : s.collect + extra; }
    else if (credit) carry -= credit; // стоимость стала меньше, разница ушла на баланс
    db.run(`UPDATE subs SET plan = ?, goal = ?, price = ?, collect = ?, carry = ?, note = ${tail(s.note)}, updated_at = ? WHERE id = ?`,
      plan, dom.GOAL_PLAN[plan] || s.goal, price, collect, carry, `${line} ${money}`, t, s.id);
    if (how.online) db.run("INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,'sub',?,?,NULL,?)", uuid(), time.today(), extra, how.online.method, s.id, cl.name, t);
  } else {
    sid = uuid();
    // прежняя подписка: остаются дни до смены. Оплаченная — цену и оплату не трогаем, стоимость оставшихся дней переносим (carry);
    // не оплаченная — к оплате только прожитые дни
    if (paid) db.run(`UPDATE subs SET days = ?, carry = ?, next_id = ?, note = ${tail(s.note)}, updated_at = ? WHERE id = ?`, q.k, (s.carry || 0) - q.oldRem, sid, `${line} Дальше — новая подписка.`, t, s.id);
    else {
      const keep = Math.max(0, s.price - q.oldRem);
      db.run(`UPDATE subs SET days = ?, price = ?, collect = ?, next_id = ?, note = ${tail(s.note)}, updated_at = ? WHERE id = ?`, q.k, keep, courier ? keep : s.collect, sid, `${line} Дальше — новая подписка.`, t, s.id);
    }
    let price, isPaid, method, collect, carry = 0;
    if (!paid) { price = q.newRem; isPaid = 0; method = s.pay_method; collect = courier ? price : 0; }
    else { carry = q.oldRem - credit; price = extra; isPaid = extra && how.online ? 1 : 0; method = extra ? (how.online ? how.online.method : 'наличные') : s.pay_method; collect = extra && !how.online ? extra : 0; }
    const note = `${line} ${money}${paid ? ` Оплачено в прежней подписке «${was}»: ${fmt(q.oldRem - credit)} сум.` : ''}`;
    db.run(`INSERT INTO subs(id, client_id, plan, days, start, trial, price, paid, pay_method, collect, carry, note, goal, first_eve, src, prev_id, created_at, updated_at)
      VALUES (?,?,?,?,?,0,?,?,?,?,?,?,?,?,'cabinet',?,?,?)`,
    sid, s.client_id, plan, q.r, q.D, price, isPaid, method, collect, carry, note, dom.GOAL_PLAN[plan] || s.goal, dom.firstEveOf({ start: q.D, days: q.r, stop_at: null }, c), s.id, t, t);
    db.run('UPDATE sub_pauses SET sub_id = ? WHERE sub_id = ? AND date >= ?', sid, s.id, q.D);
    if (how.online) db.run("INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,'sub',?,?,NULL,?)", uuid(), time.today(), extra, how.online.method, sid, cl.name, t);
  }
  if (credit) db.run('UPDATE clients SET credit = credit + ?, updated_at = ? WHERE id = ?', credit, t, cl.id);
  db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,NULL,?)', uuid(), cl.id, time.today(), `${line} ${money}`, t);
  const body = `Новый рацион «${now}» — с ${dom.dmy(q.D)}. Первая доставка — ${dom.dmy(q.E)} с 19:00 до 22:00.`
    + (extra ? (how.online ? ` Доплата получена: ${fmt(extra)} сум.` : ` Доплата курьеру при доставке: ${fmt(extra)} сум.`) : credit ? ` На баланс: ${fmt(credit)} сум. Зачтём при следующей подписке.` : '');
  const n = notices.add(cl.id, { kind: 'change', ref: `${sid}|${plan}|${t}`, title: 'Рацион изменён', body });
  if (n) setImmediate(() => notices.deliver(n).catch(() => {}));
  dom.bump(); auth.audit(null, 'sub_plan_change', 'sub', s.id, 'ok', { from: s.plan, to: plan, D: q.D, r: q.r, k: q.k, extra, credit, new_sub: sid !== s.id ? sid : null });
  return { sub_id: sid, from: q.D, eve: q.E, plan, name: now, days: q.r, extra, credit, courier: !!extra && !how.online };
}
/** Онлайн-доплата пришла (из fulfill кабинета). */
function fulfillChange(co, P) {
  const s = db.get('SELECT * FROM subs WHERE id = ?', co.from_sub), t = nowIso();
  let r;
  try {
    r = apply(target({ id: s.client_id }, s.id), co.plan, dom.cfg(), { online: { amount: co.amount, method: P.method, no: co.no } });
  } catch (e) {
    if (e.status !== 409) throw e;
    // оплатили слишком поздно — ближайшая доставка уже готовится: деньги на баланс, рацион прежний
    const cl = db.get('SELECT * FROM clients WHERE id = ?', s.client_id);
    db.run('UPDATE clients SET credit = credit + ?, updated_at = ? WHERE id = ?', co.amount, t, cl.id);
    db.run("INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,'sub',?,?,NULL,?)", uuid(), time.today(), co.amount, P.method, s.id, cl.name, t);
    db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,NULL,?)', uuid(), cl.id, time.today(),
      `Доплата за смену рациона (заказ №${co.no}, ${fmt(co.amount)} сум) пришла, когда ближайшая доставка уже готовилась. Рацион не меняли, деньги — на балансе клиента.`, t);
    const n = notices.add(cl.id, { kind: 'change', ref: `late|${co.no}`, title: 'Рацион не успели поменять', body: `Оплата ${fmt(co.amount)} сум пришла, когда ближайшая доставка уже готовилась. Деньги на вашем балансе — смените рацион ещё раз, и мы их зачтём, или напишите нам.` });
    if (n) setImmediate(() => notices.deliver(n).catch(() => {}));
    db.run('UPDATE checkouts SET status = ?, paid_at = ?, sub_id = ? WHERE id = ?', 'paid', t, s.id, co.id);
    dom.bump();
    return { sub_id: s.id, change: true, late: true };
  }
  db.run('UPDATE checkouts SET status = ?, paid_at = ?, sub_id = ?, start = ? WHERE id = ?', 'paid', t, r.sub_id, r.from, co.id);
  return { ...r, change: true };
}

/** Можно ли сейчас сменить рацион в этой подписке (кнопка в кабинете). */
const can = (s, c) => !!changeable(s, c) && payOf(s) !== 'partial';

module.exports = { changeable, can, payOf, quote, options, request, apply, fulfillChange };

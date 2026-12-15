'use strict';
// Баланс клиента в кабинете: пополнение онлайн (Payme, Click), разница при смене рациона, оплата подписки с баланса,
// поправка владельца. Каждое движение — запись в balance_ops; сам баланс — clients.credit.
const db = require('./db');
const time = require('./time');
const { err, uuid, V } = require('./util');
const auth = require('./auth');
const notices = require('./notices');
const pay = require('./pay');

const nowIso = () => time.nowIso();
const fmt = (n) => (n < 0 ? '−' : '') + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const MIN_TOPUP = 1000, MAX_TOPUP = 20000000;
const cab = () => require('./cabinet');

/** Движение по балансу (внутри транзакции вызывающего). Возвращает новый баланс. */
function add(clientId, amount, kind, note, ref = null, staffId = null) {
  amount = Math.round(amount);
  if (!amount) return db.get('SELECT credit FROM clients WHERE id = ?', clientId).credit;
  db.run('INSERT INTO balance_ops(id, client_id, amount, kind, note, ref, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?)', uuid(), clientId, amount, kind, note || '', ref, staffId, nowIso());
  db.run('UPDATE clients SET credit = credit + ?, updated_at = ? WHERE id = ?', amount, nowIso(), clientId);
  return db.get('SELECT credit FROM clients WHERE id = ?', clientId).credit;
}
const opsOf = (clientId, n = 30) => db.all('SELECT amount, kind, note, created_at FROM balance_ops WHERE client_id = ? ORDER BY created_at DESC LIMIT ?', clientId, n);

/** Для кабинета: баланс, история, способы пополнения. */
function state(cl, c) {
  return { credit: cl.credit || 0, ops: opsOf(cl.id), providers: pay.available(c).filter((p) => p.online) };
}
/** Заказ на пополнение (онлайн). sum — сумма; kind — topup или change (доплата за смену рациона, тогда from_sub и plan). */
function checkoutFor(ctx, cl, amount, provider, extra = {}) {
  const c = require('./domain').cfg(), P = pay.PROVIDERS[provider];
  if (!P || !P.online) throw err.validation('Пополнить можно только онлайн — через Payme или Click');
  if (!P.ready(c)) throw err.validation('Этот способ оплаты пока недоступен');
  const co = db.tx(() => {
    db.run(`UPDATE checkouts SET status = 'cancelled' WHERE client_id = ? AND status = 'new'
      AND NOT EXISTS (SELECT 1 FROM pay_tx t WHERE t.checkout_id = checkouts.id AND t.state = 1)`, cl.id);
    const id = uuid(), no = 1000 + db.nextCounter('checkout');
    db.run('INSERT INTO checkouts(id, no, client_id, phone, plan, days, trial, start, amount, provider, kind, from_sub, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, no, cl.id, ctx.my.phone, extra.plan || '', extra.days || 1, 0, extra.start || time.today(), amount, provider, extra.kind || 'topup', extra.from_sub || null, nowIso());
    return db.get('SELECT * FROM checkouts WHERE id = ?', id);
  });
  return { no: co.no, url: P.url(co, `${ctx.origin || 'https://ritmo-app.uz'}/my/paid/${co.no}`) };
}
/** Кабинет: пополнить баланс. */
function topup(ctx) {
  const cl = cab().profile(ctx.my, ctx.body.cid);
  const amount = V.int(ctx.body, 'amount', { min: MIN_TOPUP, max: MAX_TOPUP, label: 'Сумма' });
  const provider = V.oneOf(ctx.body, 'provider', Object.keys(pay.PROVIDERS), { label: 'Способ оплаты' });
  return checkoutFor(ctx, cl, amount, provider);
}
/** Платёжная система подтвердила пополнение: деньги — в поступления владельца и на баланс клиента. */
function fulfillTopup(co, P) {
  const cl = db.get('SELECT * FROM clients WHERE id = ?', co.client_id), t = nowIso();
  db.run("INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,'other',?,?,NULL,?)", uuid(), time.today(), co.amount, P.method, cl.id, `${cl.name}: пополнение баланса`, t);
  const credit = add(cl.id, co.amount, 'topup', `Пополнение через ${P.name}, заказ №${co.no}`, String(co.no));
  if (co.kind === 'topup') { // при смене рациона новость о смене придёт следом — отдельная о пополнении не нужна
    const n = notices.add(cl.id, { kind: 'balance', ref: 'topup:' + co.no, title: 'Баланс пополнен', body: `+${fmt(co.amount)} сум. На балансе — ${fmt(credit)} сум.` });
    if (n) setImmediate(() => notices.deliver(n).catch(() => {}));
  }
  db.run('UPDATE checkouts SET status = ?, paid_at = ? WHERE id = ?', 'paid', t, co.id);
  require('./domain').bump(); auth.audit(null, 'balance_topup', 'client', cl.id, 'ok', { no: co.no, amount: co.amount });
  return { topup: true, credit };
}
/** Возврат пополнения (Payme отменил оплату): снимаем с баланса. */
function refundTopup(co, reason) {
  const t = nowIso();
  const p = db.get("SELECT id FROM payments WHERE kind = 'other' AND ref_id = ? AND amount = ? AND cancelled_at IS NULL ORDER BY created_at DESC LIMIT 1", co.client_id, co.amount);
  if (p) db.run('UPDATE payments SET cancelled_at = ?, cancel_reason = ? WHERE id = ?', t, reason, p.id);
  add(co.client_id, -co.amount, 'topup', `${reason}: заказ №${co.no}`, String(co.no));
  db.run("UPDATE checkouts SET status = 'cancelled' WHERE id = ?", co.id);
  require('./domain').bump();
}
/** Владелец: поправить баланс (+ или −) с пояснением. */
function ownerAdjust(me, id, body) {
  if (me.role !== 'owner') throw err.forbidden();
  const cl = db.get('SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL', id);
  if (!cl) throw err.notFound('Клиент не найден');
  const amount = V.int(body, 'amount', { min: -MAX_TOPUP, max: MAX_TOPUP, label: 'Сумма' });
  if (!amount) throw err.validation('Сумма: не ноль');
  const note = V.str(body, 'note', { max: 200, label: 'Пояснение', required: false }) || (amount > 0 ? 'Пополнение владельцем' : 'Списание владельцем');
  return db.tx(() => {
    const credit = add(id, amount, 'owner', note, null, me.id);
    db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,?,?)', uuid(), id, time.today(), `Баланс ${amount > 0 ? '+' : '−'}${fmt(Math.abs(amount))} сум: ${note}. Теперь ${fmt(credit)} сум`, me.id, nowIso());
    const n = notices.add(id, { kind: 'balance', ref: uuid(), title: amount > 0 ? 'Баланс пополнен' : 'Баланс изменён', body: `${amount > 0 ? '+' : '−'}${fmt(Math.abs(amount))} сум: ${note}. На балансе — ${fmt(credit)} сум.` });
    if (n) setImmediate(() => notices.deliver(n).catch(() => {}));
    require('./domain').bump(); auth.audit(me.id, 'balance_owner', 'client', id, 'ok', { amount });
    return { ok: true, credit };
  });
}

module.exports = { add, opsOf, state, checkoutFor, topup, fulfillTopup, refundTopup, ownerAdjust, MIN_TOPUP };

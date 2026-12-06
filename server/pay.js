'use strict';
// Оплата подписки из кабинета клиента: Payme (Merchant API), Click (SHOP API), наличные курьеру.
// Ключи — только в переменных Railway, в базе их нет:
//   Payme: PP_PAYME_ID (ID кассы), PP_PAYME_KEY (ключ), PP_PAYME_TEST=1 — тестовая касса (test.paycom.uz),
//          PP_PAYME_ACCOUNT — имя поля заказа в кабинете Payme (по умолчанию order_id).
//   Click: PP_CLICK_SERVICE_ID, PP_CLICK_MERCHANT_ID, PP_CLICK_SECRET, PP_CLICK_USER_ID (необязательно).
// Новый способ оплаты (Uzum, Paynet и т.д.) — ещё один объект в PROVIDERS с теми же полями и свой обработчик.
const crypto = require('node:crypto');
const db = require('./db');
const time = require('./time');
const { uuid } = require('./util');

const env = (k) => String(process.env[k] || '').trim();
const PAYME_TIMEOUT = 43200000;          // 12 часов: после этого Payme отменяет непроведённую транзакцию
const CHECKOUT_TTL = 48 * 3600 * 1000;   // неоплаченный заказ действует двое суток
const acc = () => env('PP_PAYME_ACCOUNT') || 'order_id';

const PROVIDERS = {
  payme: {
    name: 'Payme', method: 'Payme', online: true,
    ready: () => !!(env('PP_PAYME_ID') && env('PP_PAYME_KEY')),
    test: () => env('PP_PAYME_TEST') === '1',
    /** Ссылка на оплату: m — касса, ac.<поле> — номер заказа, a — сумма в тийинах, c — куда вернуть клиента. */
    url(co, ret) {
      const m = `m=${env('PP_PAYME_ID')};ac.${acc()}=${co.no};a=${co.amount * 100};c=${ret};l=ru`;
      return `${this.test() ? 'https://test.paycom.uz' : 'https://checkout.paycom.uz'}/${Buffer.from(m).toString('base64')}`;
    },
  },
  click: {
    name: 'Click', method: 'Click', online: true,
    ready: () => !!(env('PP_CLICK_SERVICE_ID') && env('PP_CLICK_MERCHANT_ID') && env('PP_CLICK_SECRET')),
    test: () => false,
    url(co, ret) {
      const q = new URLSearchParams({ service_id: env('PP_CLICK_SERVICE_ID'), merchant_id: env('PP_CLICK_MERCHANT_ID'), amount: String(co.amount), transaction_param: String(co.no), return_url: ret });
      if (env('PP_CLICK_USER_ID')) q.set('merchant_user_id', env('PP_CLICK_USER_ID'));
      return 'https://my.click.uz/services/pay?' + q.toString();
    },
  },
  cash: {
    name: 'Наличными курьеру', method: 'наличные', online: false,
    ready: (c) => !!(c && c.cabinet && c.cabinet.cash),
    test: () => false,
  },
};
/** Какие способы оплаты сейчас доступны клиенту (порядок — как на экране). */
function available(c) { return Object.entries(PROVIDERS).filter(([, p]) => p.ready(c)).map(([id, p]) => ({ id, name: p.name, online: p.online, test: p.test() })); }

// Магазин (заказы и выдача подписки) подключает server/cabinet.js, чтобы не было круговых зависимостей.
let shop = null;
function use(s) { shop = s; }

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const nowMs = () => time.nowMs();
const expired = (co) => co.status === 'new' && nowMs() - Date.parse(co.created_at) > CHECKOUT_TTL;
const byNo = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? db.get('SELECT * FROM checkouts WHERE no = ?', n) : null; };

// ================= Payme =================
const PM = {
  auth: ['Недостаточно привилегий для выполнения метода', 'Usulni bajarish uchun huquq yetarli emas', 'Insufficient privilege'],
  req: ['Неверный запрос', 'Noto‘g‘ri so‘rov', 'Invalid request'],
  parse: ['Ошибка разбора JSON', 'JSON xatosi', 'Parse error'],
  method: ['Метод не найден', 'Usul topilmadi', 'Method not found'],
  amount: ['Неверная сумма', 'Noto‘g‘ri summa', 'Incorrect amount'],
  noOrder: ['Заказ не найден', 'Buyurtma topilmadi', 'Order not found'],
  paid: ['Заказ уже оплачен', 'Buyurtma allaqachon to‘langan', 'Order already paid'],
  old: ['Заказ устарел, оформите заново', 'Buyurtma eskirgan', 'Order expired'],
  busy: ['Заказ ожидает оплаты в другой транзакции', 'Buyurtma boshqa tranzaksiyada', 'Order is busy'],
  noTx: ['Транзакция не найдена', 'Tranzaksiya topilmadi', 'Transaction not found'],
  state: ['Невозможно выполнить операцию', 'Amalni bajarib bo‘lmaydi', 'Unable to perform operation'],
};
const pmErr = (id, code, m, data) => ({ jsonrpc: '2.0', id, error: { code, message: { ru: m[0], uz: m[1], en: m[2] }, ...(data ? { data } : {}) } });
const pmOk = (id, result) => ({ jsonrpc: '2.0', id, result });
const txOf = (extId) => db.get("SELECT * FROM pay_tx WHERE provider = 'payme' AND ext_id = ?", String(extId));
function pmCancel(t, reason, state) {
  const tm = nowMs();
  db.run('UPDATE pay_tx SET state = ?, cancel_time = ?, reason = ? WHERE id = ?', state, tm, reason, t.id);
  return { ...t, state, cancel_time: tm, reason };
}
/** Проверка заказа для CheckPerformTransaction и CreateTransaction: null — всё в порядке, иначе ошибка. */
function pmCheck(id, P) {
  const v = P.account && typeof P.account === 'object' ? P.account[acc()] : undefined;
  const co = byNo(v);
  if (!co) return { e: pmErr(id, -31050, PM.noOrder, acc()) };
  if (co.status === 'paid') return { e: pmErr(id, -31051, PM.paid, acc()) };
  if (co.status !== 'new' || expired(co)) return { e: pmErr(id, -31052, PM.old, acc()) };
  if (!Number.isSafeInteger(P.amount) || P.amount !== co.amount * 100) return { e: pmErr(id, -31001, PM.amount) };
  return { co };
}
/** Обработчик запросов Payme (JSON-RPC 2.0). HTTP-ответ всегда 200, ошибки — в поле error. */
function payme(raw, headers) {
  let body;
  try { body = JSON.parse(raw); } catch (_) { return pmErr(null, -32700, PM.parse); }
  const id = body && body.id !== undefined ? body.id : null;
  const m = String(headers.authorization || '').match(/^Basic\s+(\S+)$/i);
  let ok = false;
  if (m && PROVIDERS.payme.ready()) {
    const s = Buffer.from(m[1], 'base64').toString('utf8'), i = s.indexOf(':');
    const login = s.slice(0, i), pass = s.slice(i + 1);
    ok = i > 0 && (login === 'Paycom' || login === env('PP_PAYME_ID')) && safeEq(pass, env('PP_PAYME_KEY'));
  }
  if (!ok) return pmErr(id, -32504, PM.auth);
  if (!body || typeof body !== 'object' || typeof body.method !== 'string' || !body.params || typeof body.params !== 'object') return pmErr(id, -32600, PM.req);
  const P = body.params;
  const out = (t) => ({ create_time: t.create_time, perform_time: t.perform_time, cancel_time: t.cancel_time, transaction: t.id, state: t.state, reason: t.reason ?? null });
  switch (body.method) {
    case 'CheckPerformTransaction': {
      const r = pmCheck(id, P); if (r.e) return r.e;
      return pmOk(id, { allow: true });
    }
    case 'CreateTransaction': {
      if (typeof P.id !== 'string' || !P.id || P.id.length > 64) return pmErr(id, -32600, PM.req);
      const t = txOf(P.id);
      if (t) {
        if (t.state !== 1) return pmErr(id, -31008, PM.state);
        if (nowMs() - t.create_time > PAYME_TIMEOUT) { pmCancel(t, 4, -1); return pmErr(id, -31008, PM.state); }
        return pmOk(id, { create_time: t.create_time, transaction: t.id, state: 1 });
      }
      return db.tx(() => {
        const r = pmCheck(id, P); if (r.e) return r.e;
        const other = db.get("SELECT * FROM pay_tx WHERE provider = 'payme' AND checkout_id = ? AND state = 1", r.co.id);
        if (other) {
          if (nowMs() - other.create_time > PAYME_TIMEOUT) pmCancel(other, 4, -1);
          else return pmErr(id, -31053, PM.busy, acc());
        }
        const tid = uuid(), tm = nowMs();
        db.run("INSERT INTO pay_tx(id, provider, ext_id, checkout_id, amount, state, ext_time, create_time) VALUES (?,'payme',?,?,?,1,?,?)",
          tid, P.id, r.co.id, r.co.amount, Number.isSafeInteger(P.time) ? P.time : null, tm);
        db.run("UPDATE checkouts SET provider = 'payme' WHERE id = ?", r.co.id);
        return pmOk(id, { create_time: tm, transaction: tid, state: 1 });
      });
    }
    case 'PerformTransaction': {
      const t = txOf(P.id);
      if (!t) return pmErr(id, -31003, PM.noTx);
      if (t.state === 2) return pmOk(id, { transaction: t.id, perform_time: t.perform_time, state: 2 });
      if (t.state !== 1) return pmErr(id, -31008, PM.state);
      if (nowMs() - t.create_time > PAYME_TIMEOUT) { pmCancel(t, 4, -1); return pmErr(id, -31008, PM.state); }
      return db.tx(() => {
        const co = db.get('SELECT * FROM checkouts WHERE id = ?', t.checkout_id);
        if (!co || co.status === 'cancelled') return pmErr(id, -31008, PM.state);
        // заказ уже оплачен другим способом (например, Click в соседней вкладке) — второй раз деньги не берём
        if (db.get('SELECT 1 FROM pay_tx WHERE checkout_id = ? AND state = 2 AND id <> ?', co.id, t.id)) return pmErr(id, -31008, PM.state);
        shop.fulfill(co, 'payme');
        const tm = nowMs();
        db.run('UPDATE pay_tx SET state = 2, perform_time = ? WHERE id = ?', tm, t.id);
        return pmOk(id, { transaction: t.id, perform_time: tm, state: 2 });
      });
    }
    case 'CancelTransaction': {
      const t = txOf(P.id);
      if (!t) return pmErr(id, -31003, PM.noTx);
      const reason = Number.isInteger(P.reason) ? P.reason : null;
      if (t.state === 1) { const c = pmCancel(t, reason, -1); return pmOk(id, { transaction: c.id, cancel_time: c.cancel_time, state: -1 }); }
      if (t.state === 2) {
        return db.tx(() => {
          shop.refund(db.get('SELECT * FROM checkouts WHERE id = ?', t.checkout_id), 'Возврат через Payme');
          const c = pmCancel(t, reason, -2);
          return pmOk(id, { transaction: c.id, cancel_time: c.cancel_time, state: -2 });
        });
      }
      return pmOk(id, { transaction: t.id, cancel_time: t.cancel_time, state: t.state });
    }
    case 'CheckTransaction': {
      const t = txOf(P.id);
      if (!t) return pmErr(id, -31003, PM.noTx);
      return pmOk(id, out(t));
    }
    case 'GetStatement': {
      if (!Number.isSafeInteger(P.from) || !Number.isSafeInteger(P.to)) return pmErr(id, -32600, PM.req);
      const rows = db.all(`SELECT t.*, c.no FROM pay_tx t JOIN checkouts c ON c.id = t.checkout_id
        WHERE t.provider = 'payme' AND t.create_time BETWEEN ? AND ? ORDER BY t.create_time`, P.from, P.to);
      return pmOk(id, { transactions: rows.map((t) => ({ id: t.ext_id, time: t.ext_time, amount: t.amount * 100, account: { [acc()]: String(t.no) }, receivers: null, ...out(t) })) });
    }
    default: return pmErr(id, -32601, PM.method);
  }
}

// ================= Click =================
const CK = {
  0: 'Success', '-1': 'SIGN CHECK FAILED!', '-2': 'Incorrect parameter amount', '-3': 'Action not found', '-4': 'Already paid',
  '-5': 'User does not exist', '-6': 'Transaction does not exist', '-7': 'Failed to update user', '-8': 'Error in request from click', '-9': 'Transaction cancelled',
};
const ckTx = (extId) => db.get("SELECT * FROM pay_tx WHERE provider = 'click' AND ext_id = ?", String(extId));
function ckSign(p, complete) {
  const parts = [p.click_trans_id, p.service_id, env('PP_CLICK_SECRET'), p.merchant_trans_id];
  if (complete) parts.push(p.merchant_prepare_id);
  parts.push(p.amount, p.action, p.sign_time);
  return crypto.createHash('md5').update(parts.map((x) => String(x ?? '')).join('')).digest('hex');
}
/** Click присылает поля формой (application/x-www-form-urlencoded) или JSON. */
function ckParse(raw) {
  const t = String(raw || '').trim();
  if (t.startsWith('{')) { try { const j = JSON.parse(t); return j && typeof j === 'object' ? j : {}; } catch (_) { return {}; } }
  return Object.fromEntries(new URLSearchParams(t));
}
function click(raw, complete) {
  const p = ckParse(raw);
  const reply = (error, extra = {}) => ({ click_trans_id: p.click_trans_id ?? null, merchant_trans_id: p.merchant_trans_id ?? null, ...extra, error, error_note: CK[error] });
  const need = ['click_trans_id', 'service_id', 'merchant_trans_id', 'amount', 'action', 'sign_time', 'sign_string', ...(complete ? ['merchant_prepare_id'] : [])];
  if (!PROVIDERS.click.ready() || need.some((k) => p[k] === undefined || p[k] === '')) return reply(-8);
  if (!safeEq(ckSign(p, complete), String(p.sign_string).toLowerCase())) return reply(-1);
  if (String(p.service_id) !== env('PP_CLICK_SERVICE_ID')) return reply(-8);
  if (String(p.action) !== (complete ? '1' : '0')) return reply(-3);
  const amount = Number(p.amount);
  return db.tx(() => {
    const co = byNo(p.merchant_trans_id);
    if (!co) return reply(-5);
    if (!complete) {
      if (co.status === 'paid') return reply(-4);
      if (co.status !== 'new' || expired(co)) return reply(-9);
      if (!Number.isFinite(amount) || Math.abs(amount - co.amount) > 0.009) return reply(-2);
      const t = ckTx(p.click_trans_id);
      if (t && t.state === -1) return reply(-9);
      if (!t) {
        db.run("INSERT INTO pay_tx(id, provider, ext_id, checkout_id, amount, state, create_time) VALUES (?,'click',?,?,?,1,?)", uuid(), String(p.click_trans_id), co.id, co.amount, nowMs());
        db.run("UPDATE checkouts SET provider = 'click' WHERE id = ?", co.id);
      }
      return reply(0, { merchant_prepare_id: co.no });
    }
    const t = ckTx(p.click_trans_id);
    if (!t || t.checkout_id !== co.id || String(p.merchant_prepare_id) !== String(co.no)) return reply(-6);
    if (t.state === 2) return reply(-4);
    if (t.state === -1) return reply(-9);
    if (Number(p.error) < 0) {
      db.run('UPDATE pay_tx SET state = -1, cancel_time = ?, reason = ? WHERE id = ?', nowMs(), Number(p.error), t.id);
      return reply(-9);
    }
    if (co.status === 'paid') return reply(-4);
    if (!Number.isFinite(amount) || Math.abs(amount - co.amount) > 0.009) return reply(-2);
    shop.fulfill(co, 'click');
    db.run('UPDATE pay_tx SET state = 2, perform_time = ? WHERE id = ?', nowMs(), t.id);
    return reply(0, { merchant_confirm_id: co.no });
  });
}

/** Для экрана владельца: что подключено, тестовый ли режим и какие адреса указать в кабинетах Payme и Click. */
function status(c, origin) {
  return {
    payme: { ready: PROVIDERS.payme.ready(), test: PROVIDERS.payme.test(), account: acc(), url: `${origin}/api/pay/payme` },
    click: { ready: PROVIDERS.click.ready(), prepare: `${origin}/api/pay/click/prepare`, complete: `${origin}/api/pay/click/complete` },
    cash: { ready: PROVIDERS.cash.ready(c) },
  };
}

module.exports = { PROVIDERS, available, use, payme, click, status, ckSign, CHECKOUT_TTL };
